"""显式下载固定版本模型，服务运行时不会联网获取模型。"""
import hashlib
from pathlib import Path
from tempfile import NamedTemporaryFile

import httpx

from app.rag.local_bge import FILES, MODEL, REVISION, ROOT, verified_file


def install() -> None:
    ROOT.mkdir(parents=True, exist_ok=True)
    for name, digest in FILES.items():
        target = ROOT / Path(name).name
        try:
            verified_file(name)
        except (FileNotFoundError, ValueError):
            url = f"https://huggingface.co/Xenova/{MODEL}/resolve/{REVISION}/{name}"
            response = httpx.get(url, follow_redirects=True, timeout=120)
            response.raise_for_status()
            if hashlib.sha256(response.content).hexdigest() != digest:
                raise ValueError(f"{name} 校验失败，未安装") from None
            with NamedTemporaryFile(dir=ROOT, delete=False) as temp:
                temp.write(response.content)
            Path(temp.name).replace(target)
        print(f"OK {target.name}")


if __name__ == "__main__":
    install()
