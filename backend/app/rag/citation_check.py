"""对生成式知识库回答按行核验。整行通过后才允许发给客户端。"""

import re
from collections.abc import Iterable, Iterator

from app.rag.retrieval import Evidence

_REFERENCE = re.compile(r"\[([0-9]{1,5})\]")
_END = re.compile(r"\s*\[([1-9][0-9]{0,4})\][。.]?\s*$")


def references(text: str) -> set[int]:
    return {int(match[1]) for match in _REFERENCE.finditer(text)}


def source_sentences(text: str) -> Iterator[str]:
    for sentence in re.split(r"[。！？!?；;\n]|(?<!\d)\.(?=\s|$)", text):
        source = re.sub(r"^[-*•]\s+", "", sentence.strip()).rstrip(".")
        if source and not _REFERENCE.search(source):
            yield source


def _verify(line: str, items: list[Evidence]) -> str | None:
    end = _END.search(line)
    if end is None or int(end[1]) > len(items):
        return None
    number = int(end[1])
    claim = re.sub(r"^[-*•]\s+", "", line[: end.start()].strip()).rstrip("。！？!?；;.")
    if not claim or _REFERENCE.search(claim):
        return None
    # 复述不等于蕴含。只放行原文完整句，防止抽掉否定词、条件或量词。
    for source in source_sentences(items[number - 1].content):
        if source and source == claim:
            return f"- {source} [{number}]\n"
    return None


def verified_lines(fragments: Iterable[str], items: list[Evidence]) -> Iterator[str]:
    """逐行解析跨包的引用。过长行整体丢弃，不把后半句当成独立断言。"""
    buffer = ""
    rejected = 0
    accepted = 0
    skip = False
    for fragment in fragments:
        parts = fragment.split("\n")
        for index, part in enumerate(parts):
            if not skip:
                buffer += part
                if len(buffer) > 4096:
                    buffer = ""
                    skip = True
            if index == len(parts) - 1:
                continue
            if skip or buffer.strip():
                checked = _verify(buffer, items)
                if checked is not None:
                    accepted += 1
                    yield checked
                else:
                    rejected += 1
            buffer = ""
            skip = False
    if buffer.strip() or skip:
        checked = _verify(buffer, items)
        if checked is None:
            rejected += 1
        else:
            accepted += 1
            yield checked
    if rejected or not accepted:
        yield (
            "\n部分内容未通过原文核验，已省略。"
            if accepted
            else "回答未通过原文核验，无法给出可靠结论。"
        )
