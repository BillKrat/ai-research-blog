"""Pass only the shared Chat settings to the isolated API process."""
import json
import os
from pathlib import Path

root = Path("/Volumes/[C] Windows 11.hidden/Users")
files = list(root.glob("*/AppData/Roaming/Microsoft/UserSecrets/35f5242d-e0ef-427b-8901-a1a38c165ac4/secrets.json"))
if len(files) == 1:
    settings = json.loads(files[0].read_text(encoding="utf-8-sig"))
    for name in ("Provider", "Model", "ApiKey"):
        value = settings.get("CollaborationChat:" + name)
        if value:
            os.environ["CollaborationChat__" + name] = value
os.execvp("dotnet", ["dotnet", "AiBlogResearch.WebApi.dll"])
