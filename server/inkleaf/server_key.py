"""
The server's own way into a diary.

Every diary is sealed with a secret of its own. Until someone chooses a password there is nothing of theirs to shut that
secret away with, so the server lends them a key once their address is confirmed. The box it opens stays when a password comes: then it is what a code
by email opens, and the cookie alone no longer gets it.

The key is made from RECOVERY_KEY, which is in the server's settings and not in MongoDB. A stolen database opens
nothing. Whoever runs the server has both, and could open any diary.
"""

import base64
import hmac

from .db import Doc
from .settings import Settings


def made_from(s: Settings, *what: object) -> bytes:
    return hmac.digest(s.recovery_key.get_secret_value().encode(), "|".join(map(str, what)).encode(), "sha256")


def key_for(s: Settings, user: Doc) -> str:
    return base64.b64encode(made_from(s, "box", user["_id"], user["nonce"])).decode()
