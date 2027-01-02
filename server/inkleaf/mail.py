"""Sends letters through a mail service (SMTP), over an encrypted line."""

import logging
import smtplib
import ssl
from email.message import EmailMessage
from email.utils import formatdate, make_msgid

from fastapi import HTTPException

from .settings import Settings

log = logging.getLogger("uvicorn.error")


class NotSent(Exception):
    pass


def needs_mail(s: Settings) -> None:
    if not s.smtp_host:
        raise HTTPException(503, "This server is not set up to send email.")


def send(s: Settings, to: str, subject: str, text: str) -> None:
    """Takes a moment, so it is run beside the other work and not in the middle of it."""
    letter = EmailMessage()
    letter["From"], letter["To"], letter["Subject"] = s.mail_from, to, subject
    letter["Date"], letter["Message-ID"] = formatdate(), make_msgid(domain=s.mail_from.rpartition("@")[2].rstrip(">"))
    letter.set_content(text)
    try:
        safe = ssl.create_default_context()
        if s.smtp_security == "tls":
            line: smtplib.SMTP = smtplib.SMTP_SSL(s.smtp_host, s.smtp_port, timeout=15, context=safe)
        else:
            line = smtplib.SMTP(s.smtp_host, s.smtp_port, timeout=15)
        with line:
            if s.smtp_security == "starttls":
                # Stops here if the line cannot be encrypted, before any password is sent.
                line.starttls(context=safe)
            if s.smtp_user:
                line.login(s.smtp_user, s.smtp_password.get_secret_value())
            line.send_message(letter)
    except (OSError, smtplib.SMTPException) as problem:
        # Only the kind of problem is written down, because the rest can contain the address.
        log.error("Email not sent: %s", type(problem).__name__)
        raise NotSent from None


def tell_changed(s: Settings, to: str) -> None:
    text = (
        "The password of your diary was just changed by someone who came in with a code sent to this address."
        " Every other device was logged out.\n\nIf this was not you, someone can read your email."
        " Secure your email first, then do the same again yourself.\n"
    )
    try:
        send(s, to, "Your Ink-Leaf password was changed", text)
    except NotSent:
        pass
