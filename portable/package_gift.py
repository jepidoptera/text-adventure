"""Keep the Linux execute bit when building on Windows."""
import tarfile

with tarfile.open("dist/Christmas Present.tar.gz", "w:gz") as archive:
    with open("node_modules/.gift-build/Present", "rb") as binary:
        info = archive.gettarinfo(fileobj=binary, arcname="Present")
        info.mode = 0o755
        info.uid = info.gid = 0
        info.uname = info.gname = ""
        archive.addfile(info, binary)
