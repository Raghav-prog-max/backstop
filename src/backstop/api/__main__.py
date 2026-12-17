"""python -m backstop.api

Listens on 127.0.0.1:8010 by default. A host platform sets PORT, and a container
sets HOST=0.0.0.0 so the port is reachable from outside it.
"""

from __future__ import annotations

import os

import uvicorn


def main() -> None:
    uvicorn.run(
        "backstop.api.app:app",
        host=os.environ.get("HOST", "127.0.0.1"),
        port=int(os.environ.get("PORT", "8010")),
        reload=False,
        proxy_headers=True,
        forwarded_allow_ips="*",
    )


if __name__ == "__main__":
    main()
