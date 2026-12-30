"""Package both Mach-O slices in a Finder-ready universal app, preserving file modes."""
from pathlib import Path
import plistlib
import struct
import sys
import zipfile

work = Path('node_modules/.gift-build')


def plist(name, binary, identifier, icon):
    return plistlib.dumps(dict(
        CFBundleInfoDictionaryVersion='6.0',
        CFBundlePackageType='APPL',
        CFBundleName=name,
        CFBundleDisplayName=name,
        CFBundleExecutable=binary,
        CFBundleIconFile=icon,
        CFBundleIdentifier='local.redstaff.' + identifier,
        CFBundleShortVersionString='1.0.0',
        CFBundleVersion='1',
        LSMinimumSystemVersion='13.0',
        LSUIElement=True,
        LSApplicationCategoryType='public.app-category.adventure-games',
    ))


def universal():
    # fat_header and fat_arch are big-endian. Leave each linked slice intact.
    header = bytearray(struct.pack('>II', 0xcafebabe, 2))
    output = bytearray(48)
    alignment = 14
    for arch, cpu in [('amd64', 0x01000007), ('arm64', 0x0100000c)]:
        payload = (work / ('Present-' + arch)).read_bytes()
        magic, actual, subtype, kind = struct.unpack_from('<IIII', payload)
        if magic != 0xfeedfacf or actual != cpu or kind != 2:
            raise ValueError('Unexpected Mach-O format for ' + arch)
        output.extend(bytes(-len(output) % (1 << alignment)))
        header.extend(struct.pack('>IIIII', cpu, subtype, len(output), len(payload), alignment))
        output.extend(payload)
    output[:len(header)] = header
    return output


if 'prepare' in sys.argv:
    (work / 'Game.plist').write_bytes(plist('Adventure 2 Deluxe', 'Adventure2', 'adventure2', 'Game.icns'))
    (work / 'game.icns').write_bytes(Path('portable/game.icns').read_bytes())
else:
    with zipfile.ZipFile('dist/Christmas Present - Mac.zip', 'w') as archive:
        def add(path, data, mode=0o644):
            item = zipfile.ZipInfo('Christmas Present.app/Contents/' + path)
            item.create_system = 3
            item.external_attr = (0o100000 | mode) << 16
            archive.writestr(item, data, compress_type=zipfile.ZIP_DEFLATED)
        add('Info.plist', plist('Christmas Present', 'Present', 'present', 'Present.icns'))
        add('Resources/Present.icns', Path('portable/present.icns').read_bytes())
        add('MacOS/Present', universal(), 0o755)
