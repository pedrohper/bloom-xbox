"""Compara o inventário privado com o pacote offline. Não instala nem ativa mods."""
import argparse
import csv
from hashlib import sha256
import json
from pathlib import Path
import re


def require(condition, message):
    if not condition:
        raise ValueError(message)


def read_csv(path, headers):
    with path.open(encoding="utf-8-sig", newline="") as stream:
        table = csv.reader(stream, delimiter=";", strict=True)
        require(next(table, None) == headers.split(";"), "Cabeçalho inválido")
        for row in table:
            require(len(row) == headers.count(";") + 1, "Linha incompleta")
            yield row


def verified_files(root):
    """Only inspect known asset trees, never user configs or save folders."""
    folders = ("XBSX2/patches/", "XBSX2/textures/", "RetroArch/shaders/", "Dolphin/GameSettings/")
    files = {}
    for line in (root / "SHA256SUMS.txt").read_text(encoding="utf-8").splitlines():
        digest, name = line.split("  ", 1)
        name = name.removeprefix("./")
        if not name.startswith(folders):
            continue
        path = root / name
        require(name not in files and path.resolve() == path.absolute()
                and ".." not in path.parts and path.is_file(), "Arquivo duplo, inválido ou ausente")
        require(sha256(path.read_bytes()).hexdigest() == digest, f"SHA-256 divergente em {name}")
        files[name] = digest
    require(files, "Pacote vazio")
    return files


def patches(root, files, title, key, options, variants):
    require(re.fullmatch(r"[A-Z]{4}-\d{5}_[0-9A-F]{8}", key), "Serial ou CRC inválido")
    serial, crc = key.split("_")
    name = f"XBSX2/patches/{key}.pnach"
    require(name in files, "Patch ausente do pacote")
    body = (root / name).read_text(encoding="utf-8-sig")
    game = re.findall(r"^gametitle=(.+)$", body, re.M)
    require(len(game) == 1, "Título do patch ausente ou ambíguo")
    # The database sometimes omits spaces inside a franchise name.
    actual = re.split(r"\s+(?:\(|NTSC-|[A-Z]{4}[-_])", game[0].strip(), maxsplit=1)[0]
    require(actual.casefold().replace(" ", "") == title.casefold().replace(" ", ""),
            "Título do patch divergente")
    revision = re.search(r"\b(v\d+\.\d+)\b", game[0])
    target = dict(emulador="XBSX2", serial=serial, crc=crc,
                  revisao=revision[1] if revision else None)
    sections = re.split(r"^\[([^\]\r\n]+)\]\r?$", body, flags=re.M)
    require(sections[1::2] == options.split(" | ") and len(set(sections[1::2])) == len(sections[1::2]),
            "Opções divergentes")
    for label, section in zip(sections[1::2], sections[2::2]):
        require(re.search(r"^patch=", section, re.M), "Seção sem patch")
        yield target, label, [name]
    if "Texturas HD" in variants:
        require(revision and f"Texturas HD · {serial} {revision[1]}" in variants.split(" | "),
                "Revisão de texturas divergente")
        prefix = f"XBSX2/textures/{serial}/replacements/"
        textures = sorted(n for n in files if n.startswith(prefix) and n.endswith(".png"))
        require(textures, "Texturas ausentes")
        yield target, "Texturas HD", textures


def candidates(root, files, row, selected):
    platform, title, variants, key, options, _ = row
    if key:
        require(platform == "PlayStation 2", "Plataforma incompatível")
        yield from patches(root, files, title, key, options, variants)
    elif "Gecko" in variants:
        serial = variants.split(" · ")[-1]
        require(platform == "Nintendo GameCube" and re.fullmatch("[A-Z0-9]{6}", serial),
                "ID Gecko inválido")
        name = f"Dolphin/GameSettings/{serial}.ini"
        require(name in files, "Gecko ausente")
        body = (root / name).read_text(encoding="utf-8-sig")
        labels = re.findall(r"^\$(.*)$", body, re.M)
        require(body.startswith(f"# {title} (") and re.findall(r"^\[.*\]$", body, re.M) == ["[Gecko]"]
                and len(labels) == 1 and "Widescreen" in labels[0], "Gecko divergente")
        yield dict(emulador="Dolphin", serial=serial, crc=None, revisao=None), labels[0], [name]
    elif selected:
        if platform in ("Game Boy Color", "Game Boy Advance"):
            folder, label = "handheld", "lcd-grid-v2"
        elif platform in ("Super Nintendo", "Nintendo (NES)", "Nintendo 64", "Mega Drive", "Master System"):
            folder, label = "crt", "crt-easymode"
        else:
            return
        prefix = f"RetroArch/shaders/{folder}/"
        name = f"{prefix}{label}.slangp"
        require(name in files, "Filtro ausente")
        body = (root / name).read_text(encoding="utf-8")
        source = re.findall(r"^shader0 = (shaders/[\w/-]+\.slang)$", body, re.M)
        require(len(source) == 1 and prefix + source[0] in files, "Dependência do filtro ausente")
        yield dict(emulador="RetroArch", serial=None, crc=None, revisao=None), label, [name, prefix + source[0]]


def catalog(audit, root):
    files = verified_files(root)
    library, games, presets = {}, {}, {}
    header = "ID;Plataforma;Título;Arte;Arquivo;Status no Hub;Seleção;Mods e variantes"
    ids = set()
    for game_id, platform, title, _, _, _, selection, variants in read_csv(audit / "Biblioteca.csv", header):
        require(game_id not in ids and re.fullmatch("[a-f0-9]{20}", game_id), "ID duplicado ou inválido")
        require((platform, title) not in library, "Título ambíguo")
        ids.add(game_id)
        library[platform, title] = (game_id, selection == "Destaques", variants)
    mods = {}
    header = ("Plataforma;Jogo;Variantes e extras registrados;"
              "Patch candidato (confirmar CRC no emulador);Opções do patch;Estado")
    for row in read_csv(audit / "Mods.csv", header):
        pair = tuple(row[:2])
        require(pair in library and pair not in mods and library[pair][2] == row[2], "Mod sem vínculo exato")
        mods[pair] = row
    for pair, (game_id, selected, variants) in library.items():
        platform, title = pair
        row = mods.get(pair, [platform, title, variants, "", "", ""])
        game = dict(plataforma=platform, titulo=title, variantes=variants, inventariado=pair in mods,
                    padrao="Original", presets=[], outrosCRCs=[])
        for target, label, assets in candidates(root, files, row, selected):
            digest = sha256(json.dumps([(n, files[n]) for n in assets]).encode()).hexdigest()
            preset = dict(aparelho="Xbox Series S", jogo=game_id, opcao=label, **target,
                          padrao="Original", ativar=False, recomendar=False,
                          arquivo=assets[0] if label != "Texturas HD" else f"XBSX2/textures/{target['serial']}/replacements/",
                          arquivos=len(assets), conjuntoSHA256=digest)
            key = sha256(json.dumps(preset, sort_keys=True).encode()).hexdigest()[:24]
            presets[key] = preset
            game["presets"].append(key)
        if row[3]:
            prefix = f"XBSX2/patches/{row[3].split('_')[0]}_"
            game["outrosCRCs"] = sorted(n[len(prefix):-6] for n in files
                                         if n.startswith(prefix) and n.endswith(".pnach")
                                         and n != f"XBSX2/patches/{row[3]}.pnach")
        games[game_id] = game
    return dict(versao=1, jogos=games, presets=presets, inventario=len(mods),
                patches=sum(n.startswith("XBSX2/patches/") and n.endswith(".pnach") for n in files))


def report(data):
    lines = ["# Bloom · mods para avaliação offline", "",
             f"{len(data['jogos'])} jogos · {data['inventario']} registros de mods · "
             f"{data['patches']} patches conferidos · {len(data['presets'])} candidatos.",
             "", "Original é sempre o padrão. Nenhuma ativação ou recomendação.", ""]
    for game in data["jogos"].values():
        if game["plataforma"] not in ("PlayStation 2", "Nintendo GameCube"):
            continue
        lines += [f"## {game['titulo']} · {game['plataforma']}", ""]
        for key in game["presets"]:
            preset = data["presets"][key]
            lines.append(f"- {preset['opcao']} · {preset['serial']} · {preset['crc'] or 'CRC pendente'} "
                         f"· {preset['revisao'] or 'revisão pendente'} · `{key}`")
        if not game["presets"]:
            lines.append("Sem candidato vinculado à revisão.")
        if game["outrosCRCs"]:
            lines.append("- Outros CRCs excluídos desse serial · " + ", ".join(game["outrosCRCs"]))
        lines.append("")
    return "\n".join(lines)


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("inventario", type=Path)
    cli.add_argument("pacote", type=Path)
    cli.add_argument("saida", type=Path)
    args = cli.parse_args()
    try:
        data = catalog(args.inventario, args.pacote)
        args.saida.mkdir(mode=0o700)
        (args.saida / "manifesto.json").write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")
        (args.saida / "relatorio.md").write_text(report(data), encoding="utf-8")
    except (OSError, ValueError, csv.Error) as error:
        cli.error(str(error))


if __name__ == "__main__":
    main()
