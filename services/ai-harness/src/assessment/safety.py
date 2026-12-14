"""Conservative text checks. A clean result is not permission to publish."""
import re
import unicodedata


_SENSITIVE = re.compile(
    r"[\ud800-\udfff]|"
    r"[\w.+-]{1,64}@[\w.-]{1,190}\.[a-z]{2,63}|"
    r"\b(?:api[_-]?key|password|secret|access[_-]?token)\s*[:=]\s*['\"]?[^\s'\"]+|"
    r"-----BEGIN (?:\w+ )?PRIVATE KEY-----|https?://\S+/reports/",
    re.IGNORECASE,
)
_SOLUTION = re.compile(
    r"~~~|\x60{3}|<pre\b|<code\b|"
    r"\bdef\s+\w+\s*\([^)]*\)\s*(?:->[^:]+)?:|"
    r"\b(?:int|void|auto|double|bool|long|string)\s+\w+\s*\([^)]*\)\s*\{|"
    r"#\s*include\s*[<\"]|"
    r"(?:^|\n|:)\s*(?:print\s*\(|(?:std::)?cout\s*<<|return\s+\S+)",
    re.IGNORECASE,
)
_PRIVATE = re.compile(
    r"\b(?:hidden[_ ](?:input|output|tests?)|expected[_ ]answer|viva|vấn\s+đáp|"
    r"oral\s+(?:exam(?:ination)?|questions?)|đáp\s+án|(?:trả\s+lời|answers?)(?=\s*:)|"
    r"test ẩn|bạn (?:đã )?(?:đạo văn|sao chép)|"
    r"you (?:cheated|copied|plagiarized))\b",
    re.IGNORECASE,
)


def normalize(text: str) -> str:
    return " ".join(unicodedata.normalize("NFKC", text).casefold().split())


def valid_text(value: str) -> bool:
    return bool(value.strip()) and not _SENSITIVE.search(unicodedata.normalize("NFKC", value))


def preflight(value):
    if isinstance(value, str):
        if _SENSITIVE.search(unicodedata.normalize("NFKC", value)):
            raise ValueError("SAFETY_REVIEW_REQUIRED")
    elif isinstance(value, dict):
        for item in value.values():
            preflight(item)
    elif isinstance(value, list):
        for item in value:
            preflight(item)


def safe_feedback(message, source, questions):
    text = unicodedata.normalize("NFKC", message)
    normalized = normalize(text)
    if not normalized or _SENSITIVE.search(text) or _SOLUTION.search(text) or _PRIVATE.search(text):
        return False
    compact = "".join(normalized.split())
    original = "".join(normalize(source).split())
    if original and original in compact:
        return False
    for question in questions:
        for field in ("expected_answer", "question"):
            private = normalize(question[field]).strip(" .!?")
            if private and re.search(r"(?<!\w)" + re.escape(private) + r"(?!\w)", normalized):
                return False
    return True
