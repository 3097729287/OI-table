import os
from dataclasses import dataclass, field
from ipaddress import ip_address
from pathlib import Path

from dotenv import dotenv_values

SERVER_DIR = Path(__file__).resolve().parents[1]


@dataclass(frozen=True)
class Settings:
    admin_token: str = field(repr=False)
    data_dir: Path
    host: str = "127.0.0.1"
    port: int = 8080


def load_settings(env_file: Path = SERVER_DIR / ".env") -> Settings:
    values = dotenv_values(env_file, encoding="utf-8-sig", interpolate=False)

    def value(name, default=None):
        return os.environ.get(name, values.get(name, default))

    token = value("OI_LIBRARY_ADMIN_TOKEN")
    if not token or any(not 33 <= ord(char) <= 126 for char in token):
        raise ValueError("请在 server/.env 配置 OI_LIBRARY_ADMIN_TOKEN，使用不含空格的可打印 ASCII 字符。")

    host = value("OI_LIBRARY_HOST", "127.0.0.1")
    try:
        host = str(ip_address(host))
    except ValueError:
        raise ValueError("OI_LIBRARY_HOST 必须是 IPv4 或 IPv6 地址。") from None

    try:
        port = int(value("OI_LIBRARY_PORT", "8080"))
        if not 1 <= port <= 65535:
            raise ValueError
    except (TypeError, ValueError):
        raise ValueError("OI_LIBRARY_PORT 必须是 1 至 65535 的整数。") from None

    data_dir = Path(value("OI_LIBRARY_DATA_DIR") or "data")
    if not data_dir.is_absolute():
        data_dir = env_file.resolve().parent / data_dir
    return Settings(admin_token=token, data_dir=data_dir, host=host, port=port)
