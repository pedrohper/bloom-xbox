import hashlib
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest


class ModsTest(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.package = self.root / 'package'
        self.out = self.root / 'out'
        self.library = self.root / 'Biblioteca.csv'
        self.library.write_text(
            '\ufeffID;Plataforma;Título;Arte;Arquivo;Status no Hub;Seleção;Mods e variantes\n'
            '10000000000000000001;PlayStation 2;Piloto;;;;Destaques;Texturas HD · SLUS-12345 v2.00\n'
            '10000000000000000002;Mega Drive;Piloto;;;;Destaques;Tradução PT-BR\n'
            '10000000000000000003;Nintendo GameCube;Ilha;;;;Destaques;16:9 opcional · Gecko · GAAA01\n'
            '10000000000000000004;PlayStation 2;Ilha;;;;Destaques;\n'
        )
        self.mods = self.root / 'Mods.csv'
        self.mods.write_text(
            'Plataforma;Jogo;Variantes e extras registrados;Patch candidato (confirmar CRC no emulador);Opções do patch;Estado\n'
            'PlayStation 2;Piloto;Texturas HD · SLUS-12345 v2.00;SLUS-12345_ABCDEF01;60 FPS | Video Mode;\n'
            'Mega Drive;Piloto;Tradução PT-BR;;;\n'
            'Nintendo GameCube;Ilha;16:9 opcional · Gecko · GAAA01;;;\n'
            'PlayStation 2;Ilha;;;;\n'
        )
        self.patch = 'XBSX2/patches/SLUS-12345_ABCDEF01.pnach'
        self.files = {
            self.patch: 'gametitle=Piloto (v2.00)\n[60 FPS]\npatch=1,EE,1000,word,1\n'
                        '[Video Mode]\npatch=1,EE,1000,word,2\n',
            'XBSX2/patches/SLUS-12345_ABCDEF02.pnach': 'gametitle=Piloto (v1.00)\n',
            'XBSX2/textures/SLUS-12345/replacements/p.png': 'texture',
            'Dolphin/GameSettings/GAAA01.ini': '# Ilha (USA)\n[Gecko]\n$Widescreen\n00000000 00000000\n',
            'RetroArch/shaders/crt/crt-easymode.slangp': 'shaders = 1\nshader0 = shaders/crt-easymode.slang\n',
            'RetroArch/shaders/crt/shaders/crt-easymode.slang': 'filter',
        }
        self.write_package()

    def write_package(self):
        hashes = []
        for name, data in self.files.items():
            path = self.package / name
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text(data)
            hashes.append(f'{hashlib.sha256(data.encode()).hexdigest()}  {name}\n')
        (self.package / 'SHA256SUMS.txt').write_text(''.join(hashes))

    def generate(self, *extra, valid=True):
        cmd = [sys.executable, '-B', Path(__file__).with_name('mods.py'),
               self.root, self.package, self.out, *extra]
        result = subprocess.run(cmd, capture_output=True, text=True)
        if valid:
            self.assertEqual(result.returncode, 0, result.stderr)
            return json.loads((self.out / 'manifesto.json').read_text())
        self.assertEqual(result.returncode, 2)
        self.assertNotIn('Traceback', result.stderr)

    def test_only_exact_platform_title_and_selected_crc_create_candidates(self):
        data = self.generate()
        self.assertEqual(len(data['jogos']), 4)
        self.assertEqual(data['jogos']['10000000000000000002']['variantes'], 'Tradução PT-BR')
        self.assertEqual(data['jogos']['10000000000000000004']['presets'], [])
        self.assertEqual(data['jogos']['10000000000000000001']['outrosCRCs'], ['ABCDEF02'])
        self.assertEqual(len(data['presets']), 5)
        for preset in data['presets'].values():
            self.assertEqual(preset['aparelho'], 'Xbox Series S')
            self.assertEqual(preset['padrao'], 'Original')
            self.assertFalse(preset['ativar'])
            self.assertFalse(preset['recomendar'])
            if preset['emulador'] == 'XBSX2':
                self.assertEqual(preset['jogo'], '10000000000000000001')
                self.assertEqual(preset['crc'], 'ABCDEF01')
                self.assertEqual(preset['revisao'], 'v2.00')
            elif preset['emulador'] == 'Dolphin':
                self.assertEqual(preset['serial'], 'GAAA01')
            else:
                self.assertEqual(preset['jogo'], '10000000000000000002')
                self.assertIsNone(preset['crc'])
        self.assertEqual((self.package / self.patch).read_text(), self.files[self.patch])
        self.assertTrue((self.out / 'relatorio.md').is_file())
        self.generate(valid=False)
        self.assertEqual(json.loads((self.out / 'manifesto.json').read_text()), data)

    def test_rejects_ambiguous_library_matches(self):
        with self.library.open('a') as f:
            f.write('10000000000000000005;Mega Drive;Piloto;;;;Destaques;Tradução PT-BR\n')
        self.generate(valid=False)
        self.assertFalse(self.out.exists())

    def test_rejects_modified_assets_including_shader_dependencies(self):
        for name, content in self.files.items():
            with self.subTest(name=name):
                (self.package / name).write_text(content + '!')
                self.generate(valid=False)
                self.assertFalse(self.out.exists())
                (self.package / name).write_text(content)

    def test_rejects_mismatched_metadata_even_with_valid_hashes(self):
        for old, new in [('Piloto', 'Piloto II'), ('[60 FPS]', '[30 FPS]'), ('v2.00', 'v1.00')]:
            with self.subTest(new=new):
                baseline = self.files[self.patch]
                self.files[self.patch] = baseline.replace(old, new)
                self.write_package()
                self.generate(valid=False)
                self.assertFalse(self.out.exists())
                self.files[self.patch] = baseline

    def test_rejects_unsafe_patch_path(self):
        self.mods.write_text(self.mods.read_text().replace('SLUS-12345_ABCDEF01', '../x'))
        self.generate(valid=False)
        self.assertFalse(self.out.exists())
