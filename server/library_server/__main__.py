import sys

import uvicorn

from .app import create_app
from .config import load_settings


def main():
    try:
        settings = load_settings()
    except (ValueError, OSError) as error:
        sys.exit(str(error))
    uvicorn.run(
        create_app(settings),
        host=settings.host,
        port=settings.port,
        workers=1,
        limit_concurrency=16,
    )


if __name__ == "__main__":
    main()
