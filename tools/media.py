"""Build local-only Bloom media in a fresh directory. Never scan input folders."""
import argparse
import hashlib
import json
from pathlib import Path
import re
import tempfile
from xml.etree import ElementTree as ET

# Only these reviewed recordings may enter the optional pack.
TRACKS = {
    'Easy Lemon.mp3': ('dia.mp3', '2486b8ecfe4575f9ab31613a2c03c2ee45e6e5280301d05b4dd7237c9e1c2531'),
    'Clair de lune.mp3': ('noite.mp3', 'e8c08b2bdc6a93678e7a22d2018a368027bf35fb1c3f1a30581474af9e176d1a'),
}
CREDITS = """Easy Lemon — Kevin MacLeod (incompetech.com), CC BY 4.0, MP3 original
https://incompetech.com/music/royalty-free/mp3-royaltyfree/Easy%20Lemon.mp3
https://creativecommons.org/licenses/by/4.0/
Clair de lune — Claude Debussy, piano Laurens Goedhart (2011), CC BY 3.0, Ogg convertido em MP3
https://commons.wikimedia.org/wiki/File:Clair_de_lune_(Claude_Debussy)_Suite_bergamasque.ogg
https://creativecommons.org/licenses/by/3.0/
"""
EFFECTS = {
    'back.wav': 'a3f7b67db48bc502f351484acd940c82e976d03e6db7d9ef0f986f0a69d6db9f',
    'move.wav': '08aff637bcb5e6ea1124c1fc8bb7544f6fccd61819c954451a769c244c1a17b3',
    'open.wav': 'f0b0519b4d63d0948660ee3712bdcd9bcac10afc5e52613b9fd2b9b007318a30',
    'star.wav': '0747bfc95af993dbbb0b7f7e7a8502741ab7844c46e0f8639b8051027a8da035',
    'switch-album.wav': '9186c751e8c86617680b14d4719c8d733d5540cf6ad61b3ece7041fd7bea4369',
    'switch-controls.wav': '94f0f5f2edcbb64ce10d092d160138910eebaed112603e440a2b0174eaee7d74',
    'switch-settings.wav': 'd6d9ad169fe519d94c06d89d9b0f3130cf36e0e8eac2dbef2584f37a404bd6c2',
    'switch-user.wav': 'b47b978dfb22535ccb957be258b0b0bd31d9c702e4e89418ca64fb3907ea62dd',
    'tab.wav': '172ffc65cecfcdfa38ca3c68b946e36a5f6b188fd777561c42d407cc4d23bd05',
}


def read(path, limit):
    if path.is_symlink() or not path.is_file() or not 0 < path.stat().st_size <= limit:
        raise ValueError(f'Arquivo ausente, link ou tamanho inválido: {path.name}')
    return path.read_bytes()


def copy_audio(dest, effects, music):
    def copy(folder, name, target, digest):
        data = read(folder / name, 16 << 20)
        if hashlib.sha256(data).hexdigest() != digest:
            raise ValueError(f'Áudio diferente da gravação revisada: {name}')
        (dest / target).write_bytes(data)

    if effects:
        for name, digest in EFFECTS.items():
            copy(effects, name, name, digest)
    if music:
        for name, (target, digest) in TRACKS.items():
            copy(music, name, target, digest)
        (dest / 'creditos.txt').write_text(CREDITS, encoding='utf-8')


def write_props(root, files):
    project = ET.Element('Project', xmlns='http://schemas.microsoft.com/developer/msbuild/2003')
    group = ET.SubElement(project, 'ItemGroup')
    for file in sorted(files):
        relative = str(file.relative_to(root)).replace('/', '\\')
        item = ET.SubElement(group, 'Content', Include='$(MSBuildThisFileDirectory)' + relative)
        ET.SubElement(item, 'Link').text = 'Web\\' + relative
    ET.ElementTree(project).write(root / 'BloomMedia.props', encoding='utf-8', xml_declaration=True)


def prepare(output, catalog, covers, effects=None, music=None):
    if output.exists() or output.is_symlink():
        raise FileExistsError(output)
    prefix = 'window.CATALOGO='
    raw = read(catalog, 8 << 20).decode()
    if not raw.startswith(prefix):
        raise ValueError('Formato inválido')
    data = json.loads(raw[len(prefix):])
    if set(data) != {'sis', 'jogos'}:
        raise ValueError('Campos inesperados no catálogo')
    with tempfile.TemporaryDirectory(dir=output.parent) as temp:
        root = Path(temp) / 'media'
        art = root / 'covers'
        audio = root / 'audio'
        art.mkdir(parents=True)
        audio.mkdir()
        copy_audio(audio, effects, music)
        versions = {}
        seen = set()
        for row in data['jogos']:
            code = row[0]
            if (len(row) != 10 or not re.fullmatch('[a-f0-9]{20}', code) or code in seen
                    or not 0 <= row[2] < len(data['sis']) or not isinstance(row[7], list)):
                raise ValueError('Entrada de catálogo inválida')
            seen.add(code)
            if not row[8]:
                continue
            image = read(covers / (code + '.webp'), 4 << 20)
            if (image[:4] != b'RIFF' or image[8:12] != b'WEBP'
                    or int.from_bytes(image[4:8], 'little') != len(image) - 8):
                raise ValueError(f'WebP inválido: {code}')
            (art / (code + '.webp')).write_bytes(image)
            for name in row[7]:
                key = data['sis'][row[2]] + '\0' + name
                digest = hashlib.sha256(key.encode()).hexdigest()
                if versions.setdefault(digest, code) != code:
                    raise ValueError('Versão ambígua no catálogo')
        index = root / 'covers.tsv'
        index.write_text(''.join(f'{k}\t{v}\n' for k, v in sorted(versions.items())), encoding='ascii')
        # Catalog data is for Android only. Five base sound effects already ship on Xbox.
        (root / 'catalogo.js').write_text(prefix + json.dumps(data, ensure_ascii=False, separators=(',', ':')) + '\n', encoding='utf-8')
        extra = [x for x in audio.iterdir() if x.suffix != '.wav' or x.name.startswith('switch-')]
        write_props(root, [index, *art.iterdir(), *extra])
        root.rename(output)


if __name__ == '__main__':
    cli = argparse.ArgumentParser(description=__doc__)
    for arg in ('output', 'catalog', 'covers', '--effects', '--music'):
        cli.add_argument(arg, type=Path)
    prepare(**vars(cli.parse_args()))
