"""Inspect an Xbox RetroArch configuration without exposing its credentials."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import re

BIND = re.compile(rb'^(input_player1_\w+_(?:axis|btn) = )"([^"\r\n]*)"(?=\r?$)', re.M)


def inspect_input(raw):
    pairs = re.findall(rb'^(input_\w+) = "([^"\r\n]*)"\r?$', raw, re.M)
    fields = dict(pairs)
    if len(fields) != len(pairs) or not BIND.search(raw):
        raise ValueError("Arquivo incompleto ou ambíguo")
    return dict(xinput=fields.get(b'input_joypad_driver') == b'xinput',
                autodetect=fields.get(b'input_autodetect_enable') == b'true',
                overrides=sum(value != b'nul' for _, value in BIND.findall(raw)))


def reset_input(raw):
    report = inspect_input(raw)
    if not report['xinput'] or not report['autodetect']:
        raise ValueError("Confirme o XInput e a detecção automática primeiro")
    return BIND.sub(rb'\g<1>"nul"', raw)


def stage(raw, directory):
    """Keep the original bytes privately before proposing any changes."""
    directory.mkdir(mode=0o700, parents=True, exist_ok=False)
    for name, payload in [('backup.cfg', raw), ('candidate.cfg', reset_input(raw))]:
        path = directory / name
        with os.fdopen(os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600), 'wb') as f:
            f.write(payload)
            f.flush()
            os.fsync(f.fileno())
        if hashlib.sha256(path.read_bytes()).digest() != hashlib.sha256(payload).digest():
            raise IOError("Falha ao conferir a cópia")


if __name__ == '__main__':
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument('config', type=Path)
    cli.add_argument('--stage', type=Path, help='Pasta privada nova para backup e proposta de ajuste')
    args = cli.parse_args()
    raw = args.config.read_bytes()
    print(json.dumps(inspect_input(raw)))
    if args.stage:
        stage(raw, args.stage)
