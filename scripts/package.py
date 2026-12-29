"""Package the reviewed sources."""
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile

ROOT = Path(__file__).resolve().parent.parent


def release_bytes(name):
    path = Path(name)
    if (path.is_absolute() or path.as_posix() != name or '..' in path.parts
            or chr(92) in name or not name or ':' in name):
        raise ValueError('Invalid release path')
    item = ROOT
    for part in path.parts:
        item = item / part
        if item.is_symlink():
            raise ValueError('Symbolic link in ' + name)
    if not item.is_file():
        raise ValueError('Missing ' + name)
    return item.read_bytes()


names = release_bytes('scripts/release-files.txt').decode('utf-8').splitlines()
if len(names) != len(set(names)) or 'scripts/release-files.txt' not in names:
    raise ValueError('Check the release inventory')
files = {name: release_bytes(name) for name in names}
archive = ROOT / 'Tron-3D-v012-source.zip'
if archive.is_symlink():
    raise ValueError('Refusing to overwrite a symbolic link')
with ZipFile(archive, 'w', ZIP_DEFLATED, compresslevel=9) as bundle:
    for name, data in files.items():
        bundle.writestr(name, data)
with ZipFile(archive) as bundle:
    if bundle.testzip() or bundle.namelist() != names:
        raise ValueError('Invalid archive')
    for name, data in files.items():
        if bundle.read(name) != data:
            raise ValueError('Archive mismatch for ' + name)
print(f'{archive.name} · {len(names)} verified files · {archive.stat().st_size:,} bytes')
