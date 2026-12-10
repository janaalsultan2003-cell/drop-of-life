"""Text normalization shared by chat model training and runtime."""
import re

_DIAC = re.compile('[ً-ْـ]')  # Diacritics and tatweel
_LETTERS = str.maketrans('أإآةىؤئ', 'اااهيوي')  # Normalize similar letters
_ARABIC = re.compile('[؀-ۿ]')
_LATIN = re.compile('[a-zA-Z]')
_TYPES = re.compile(r'\b(?:ab|a|b|o)\s*[+-]', re.I)  # Blood types are not English text


def normalize(text):
    """Normalize Arabic text."""
    t = _DIAC.sub('', (text or '').lower()).translate(_LETTERS)
    t = re.sub(r'[^\w+\-\s]', ' ', t)  # Punctuation -> space (keep + and - for blood types)
    return re.sub(r'\s+', ' ', t).strip()


def detect_lang(text, default='ar'):
    """Detect message language (ar / en), defaulting to the site language."""
    if _ARABIC.search(text or ''):
        return 'ar'
    return 'en' if _LATIN.search(_TYPES.sub(' ', text or '')) else default
