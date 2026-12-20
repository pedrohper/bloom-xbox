import hashlib
import json
import tempfile
import unittest
from pathlib import Path
from xml.etree import ElementTree
import media


class Package(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.out = self.root / 'pack'
        self.code = 'a' * 20
        self.row = [self.code, 'Jogo', 0, 1, '', 0, [], ['A (US)', 'A (JP)'], 1, -1]
        self.cover = self.root / (self.code + '.webp')
        self.cover.write_bytes(b'RIFF\x08\x00\x00\x00WEBPVP8 ')
        (self.root / 'Bloom.cfg').write_text('private')
        (self.root / ('b' * 20 + '.webp')).write_bytes(self.cover.read_bytes())
        for file in ['wallpaper.jpg', 'notas.mp3', 'privado.wav', 'extra.js']:
            (self.root / file).write_text('private')

    def build(self):
        source = self.root / 'catalogo.js'
        source.write_text('window.CATALOGO=' + json.dumps({'sis': ['Wii'], 'jogos': [self.row]}))
        media.prepare(self.out, source, self.root)

    def test_only_referenced_covers_and_exact_versions(self):
        self.build()
        self.assertEqual([f.name for f in (self.out / 'covers').iterdir()], [self.cover.name])
        index = (self.out / 'covers.tsv').read_text()
        for version in self.row[7]:
            digest = hashlib.sha256(('Wii\0' + version).encode()).hexdigest()
            self.assertIn(digest + '\t' + self.code + '\n', index)
        self.assertNotIn('A (US)', index)
        props = ElementTree.parse(self.out / 'BloomMedia.props')
        links = [x.text for x in props.iter() if x.tag.endswith('}Link')]
        self.assertEqual(sorted(links), sorted(['Web\\covers.tsv', 'Web\\covers\\' + self.cover.name]))
        self.assertNotIn('*', (self.out / 'BloomMedia.props').read_text())
        with self.assertRaises(FileExistsError):
            self.build()

    def test_ambiguous_or_invalid_id_rejected(self):
        self.row[0] = '../private'
        with self.assertRaises(ValueError):
            self.build()
        self.assertFalse(self.out.exists())

    def test_no_links_or_corrupt_webp(self):
        self.cover.write_text('not a cover')
        with self.assertRaises(ValueError):
            self.build()
        self.cover.unlink()
        self.cover.symlink_to(self.root / ('b' * 20 + '.webp'))
        with self.assertRaises(ValueError):
            self.build()
        self.assertFalse(self.out.exists())

    def test_unrelated_music_and_config_do_not_enter(self):
        (self.root / 'Easy Lemon.mp3').write_text('private')
        with self.assertRaises(ValueError):
            media.copy_audio(self.root, None, self.root)

    def test_project_excludes_unlisted_files_and_loads_pack_only_by_opt_in(self):
        folder = Path(__file__).resolve().parents[1] / 'src/RetroHub.Xbox'
        xml = ElementTree.parse(folder / 'RetroHub.Xbox.csproj')
        files = [x.attrib['Include'].replace(chr(92), '/') for x in xml.findall('.//{*}Content')]
        self.assertNotIn('Web/*', files)
        self.assertIn('Web/open.wav', files)
        self.assertIn('Web/app.js', files)
        imports = [x for x in xml.findall('.//{*}Import') if x.attrib['Project'] == '$(BloomMediaProps)']
        self.assertEqual(len(imports), 1)
        self.assertEqual(imports[0].attrib['Condition'], "'$(BloomMediaProps)' != ''")
