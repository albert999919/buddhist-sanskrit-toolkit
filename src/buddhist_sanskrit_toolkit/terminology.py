"""Tang-Song Canonical Buddhist Chinese terminology guard (唐宋译经名相规约审校).

Audits Chinese and Sanskrit-Chinese parallel translation drafts against attested
Tang- and Song-dynasty Taishō Tripiṭaka renderings (Xuanzang, Śubhakarasiṃha,
Vajrabodhi, Amoghavajra, Yijing, Dharmapāla), supporting Traditional/Simplified
Chinese normalization, context exclusions, conditional Sanskrit-Chinese alignment,
and intra-document translation-stratum consistency checks.
"""

from __future__ import annotations

from dataclasses import dataclass
from importlib import resources
import json
from pathlib import Path
import re

from .translit import normalize_iso15919_to_iast

REQUIRED_RULE_KEYS = {
    "id",
    "sanskrit_iast",
    "preferred_zh",
    "accepted_zh",
    "forbidden_zh",
    "severity",
    "rationale_zh",
    "rationale_en",
}

VALID_SEVERITIES = {"error", "warning", "info"}
VALID_ATTESTATIONS = {"attested", "modern_proposed", "style_preference"}
VALID_RULE_TYPES = {"standard", "conditional", "orthography"}

_TRAD_TO_SIMP_MAP = str.maketrans(
    {
        "壇": "坛",
        "師": "师",
        "護": "护",
        "闍": "阇",
        "羅": "罗",
        "薩": "萨",
        "剛": "刚",
        "識": "识",
        "瑪": "玛",
        "顱": "颅",
        "歸": "归",
        "呪": "咒",
        "禮": "礼",
        "結": "结",
        "處": "处",
        "壞": "坏",
        "敵": "敌",
        "嚕": "噜",
        "遜": "逊",
        "鉢": "钵",
        "訥": "讷",
        "銘": "铭",
        "囉": "啰",
        "賀": "贺",
        "災": "灾",
        "鉤": "钩",
        "誅": "诛",
        "懷": "怀",
        "閻": "阎",
        "薈": "荟",
        "續": "续",
        "麼": "麽",
        "網": "网",
        "毘": "毗",
        "盧": "卢",
        "頂": "顶",
        "總": "总",
        "執": "执",
        "聖": "圣",
        "觀": "观",
        "覺": "觉",
        "義": "义",
        "經": "经",
        "論": "论",
        "軌": "轨",
        "儀": "仪",
        "養": "养",
        "眾": "众",
        "會": "会",
        "輪": "轮",
        "寶": "宝",
        "莊": "庄",
        "嚴": "严",
        "勝": "胜",
        "無": "无",
        "滅": "灭",
        "應": "应",
        "殺": "杀",
        "賊": "贼",
        "離": "离",
        "讚": "赞",
        "贊": "赞",
        "歡": "欢",
        "親": "亲",
        "燈": "灯",
        "煙": "烟",
        "綠": "绿",
        "貝": "贝",
        "唄": "呗",
        "萬": "万",
        "與": "与",
        "於": "于",
        "諸": "诸",
        "體": "体",
        "髑": "髑",
        "髏": "髅",
        "摶": "抟",
        "賢": "贤",
        "譯": "译",
        "記": "记",
        "傳": "传",
        "隨": "随",
        "願": "愿",
        "繡": "绣",
        "雜": "杂",
        "響": "响",
        "飲": "饮",
        "訶": "诃",
        "芻": "刍",
        "峯": "峰",
        "樓": "楼",
        "閣": "阁",
        "彌": "弥",
        "攝": "摄",
        "釋": "释",
        "變": "变",
        "範": "范",
        "愛": "爱",
        "補": "补",
        "頭": "头",
        "納": "纳",
        "蓮": "莲",
        "華": "华",
        "語": "语",
        "實": "实",
        "蘇": "苏",
        "門": "门",
        "說": "说",
        "請": "请",
        "問": "问",
        "乘": "乘",
        "現": "现",
        "證": "证",
        "略": "略",
        "念": "念",
        "誦": "诵",
    }
)

# (id, Sanskrit term, Tang rendering, Old rendering, compounds to strip before checking old rendering)
CONSISTENCY_PAIRS: tuple[tuple[str, str, str, str, tuple[str, ...]], ...] = (
    ("CST001", "Avalokiteśvara", "观自在", "观世音", ()),
    ("CST002", "Mañjuśrī", "曼殊室利", "文殊师利", ()),
    ("CST003", "bhikṣu", "苾刍", "比丘", ("比丘尼",)),
    ("CST004", "samādhi", "三摩地", "三昧", ("三昧耶",)),
)

_MANTRA_ZH_HINTS = (
    "真言",
    "陀罗尼",
    "咒",
    "莎诃",
    "娑婆诃",
    "萨婆诃",
    "娑嚩贺",
    "吽",
    "唵",
    "嗡！",
    "嗡，",
    "嗡 ",
)


def normalize_zh(text: str) -> str:
    """1-to-1 length-preserving Traditional-to-Simplified normalization for Buddhist terms."""
    return text.translate(_TRAD_TO_SIMP_MAP)


@dataclass(frozen=True, slots=True)
class TermRule:
    rule_id: str
    rule_type: str
    sanskrit_iast: str
    sanskrit_patterns: tuple[str, ...]
    sanskrit_negative_patterns: tuple[str, ...]
    preferred_zh: str
    accepted_zh: tuple[str, ...]
    forbidden_zh: tuple[str, ...]
    exclude_contexts: tuple[str, ...]
    require_mantra_context: bool
    attestation: str
    period: str
    severity: str
    citation: str
    rationale_zh: str
    rationale_en: str


@dataclass(frozen=True, slots=True)
class TermMatch:
    rule_id: str
    severity: str
    line: int
    column: int
    matched_text: str
    preferred_zh: str
    sanskrit_iast: str
    citation: str
    attestation: str
    period: str
    message_zh: str
    message_en: str


def _ensure_str_list(val: object, field_name: str, rid: str, source_label: str) -> list[str]:
    if not isinstance(val, list) or not all(isinstance(x, str) for x in val):
        raise ValueError(
            f"Rule '{rid}' in {source_label}: field '{field_name}' must be a JSON array of strings."
        )
    return val


def validate_rule_entry(item: dict, source_label: str = "terminology") -> None:
    """Validate schema, scalar/list types, and regex syntax of a terminology JSON entry."""
    if not isinstance(item, dict):
        raise ValueError(f"Invalid rule in {source_label}: expected JSON object, got {type(item).__name__}.")
    missing = REQUIRED_RULE_KEYS - set(item.keys())
    if missing:
        rid_raw = item.get("id", "<missing-id>")
        raise ValueError(f"Rule '{rid_raw}' in {source_label} is missing required fields: {sorted(missing)}")

    for scalar_key in ("id", "sanskrit_iast", "preferred_zh", "severity", "rationale_zh", "rationale_en"):
        val = item.get(scalar_key)
        if not isinstance(val, str) or not val.strip():
            raise ValueError(
                f"Invalid rule in {source_label}: field '{scalar_key}' must be a non-empty string."
            )

    rid = item["id"]
    rtype = item.get("rule_type", "standard")
    if not isinstance(rtype, str) or rtype not in VALID_RULE_TYPES:
        raise ValueError(
            f"Rule '{rid}' in {source_label}: invalid rule_type {rtype!r} (expected {sorted(VALID_RULE_TYPES)})."
        )
    if "period" in item and (not isinstance(item["period"], str) or not item["period"].strip()):
        raise ValueError(f"Rule '{rid}' in {source_label}: field 'period' must be a non-empty string.")
    if "citation" in item and not isinstance(item["citation"], str):
        raise ValueError(f"Rule '{rid}' in {source_label}: field 'citation' must be a string.")
    if "require_mantra_context" in item and not isinstance(item["require_mantra_context"], bool):
        raise ValueError(f"Rule '{rid}' in {source_label}: field 'require_mantra_context' must be a boolean.")

    _ensure_str_list(item["accepted_zh"], "accepted_zh", rid, source_label)
    _ensure_str_list(item["forbidden_zh"], "forbidden_zh", rid, source_label)
    if "exclude_contexts" in item:
        _ensure_str_list(item["exclude_contexts"], "exclude_contexts", rid, source_label)

    for pat_field in ("sanskrit_patterns", "sanskrit_negative_patterns"):
        if pat_field in item:
            pats = _ensure_str_list(item[pat_field], pat_field, rid, source_label)
            for pat in pats:
                try:
                    re.compile(pat, flags=re.IGNORECASE)
                except re.error as exc:
                    raise ValueError(
                        f"Rule '{rid}' in {source_label} has invalid regex '{pat}' in '{pat_field}': {exc}"
                    ) from exc

    sev = item["severity"]
    if sev not in VALID_SEVERITIES:
        raise ValueError(f"Rule '{rid}' has invalid severity '{sev}' (expected {sorted(VALID_SEVERITIES)}).")
    att = item.get("attestation", "attested")
    if not isinstance(att, str) or att not in VALID_ATTESTATIONS:
        raise ValueError(
            f"Rule '{rid}' has invalid attestation {att!r} (expected {sorted(VALID_ATTESTATIONS)})."
        )
    if att == "attested" and not str(item.get("citation", "")).strip():
        raise ValueError(f"Attested rule '{rid}' must provide a non-empty 'citation'.")


def load_terminology(custom_path: str | Path | None = None) -> list[TermRule]:
    """Load and validate built-in Tang-Song terminology rules, optionally merged with a custom JSON file."""
    data_text = (
        resources.files("buddhist_sanskrit_toolkit")
        .joinpath("data/tang_terminology.json")
        .read_text(encoding="utf-8")
    )
    raw_entries = json.loads(data_text)
    if not isinstance(raw_entries, list):
        raise ValueError("Built-in terminology file must be a JSON array.")
    for entry in raw_entries:
        validate_rule_entry(entry, "built-in tang_terminology.json")

    if custom_path is not None:
        cpath = Path(custom_path)
        if not cpath.exists():
            raise FileNotFoundError(f"Custom terminology file not found: {cpath}")
        extra_entries = json.loads(cpath.read_bytes().decode("utf-8-sig"))
        if not isinstance(extra_entries, list):
            raise ValueError(f"Custom terminology file '{cpath}' must contain a JSON array of rule objects.")
        by_id = {item["id"]: item for item in raw_entries}
        for item in extra_entries:
            validate_rule_entry(item, str(cpath))
            by_id[item["id"]] = item
        raw_entries = list(by_id.values())

    rules: list[TermRule] = []
    for item in raw_entries:
        pref = item["preferred_zh"]
        acc_raw = list(item.get("accepted_zh", []))
        if pref not in acc_raw:
            raise ValueError(
                f"Rule '{item['id']}' preferred_zh '{pref}' must be explicitly listed in accepted_zh."
            )
        rules.append(
            TermRule(
                rule_id=item["id"],
                rule_type=item.get("rule_type", "standard"),
                sanskrit_iast=item["sanskrit_iast"],
                sanskrit_patterns=tuple(item.get("sanskrit_patterns", item.get("sanskrit_stems", []))),
                sanskrit_negative_patterns=tuple(item.get("sanskrit_negative_patterns", [])),
                preferred_zh=pref,
                accepted_zh=tuple(acc_raw),
                forbidden_zh=tuple(item.get("forbidden_zh", [])),
                exclude_contexts=tuple(item.get("exclude_contexts", [])),
                require_mantra_context=bool(item.get("require_mantra_context", False)),
                attestation=item.get("attestation", "attested"),
                period=item.get("period", "Tang"),
                severity=item["severity"],
                citation=item.get("citation", item.get("authority", "")),
                rationale_zh=item["rationale_zh"],
                rationale_en=item["rationale_en"],
            )
        )
    return rules


def _has_cjk(s: str) -> bool:
    return any("\u4e00" <= ch <= "\u9fff" or "\u3400" <= ch <= "\u4dbf" for ch in s)


def _has_sanskrit_latin(s: str) -> bool:
    low = normalize_iso15919_to_iast(s).lower()
    if any(ch in low for ch in "āīūṛṝḷḹṅñṭḍṇśṣṃḥ"):
        return True
    stripped = low.strip()
    if "|" in stripped and not stripped.startswith("|") and re.search(r"[a-z]{2,}", stripped):
        return True
    return bool(
        re.search(
            r"\b(?:oṃ|namaḥ|namo|namas|svāhā|vajr\w*|buddh\w*|dharm\w*|bodhisattv\w*|"
            r"bhagav\w*|arhan\w*|arhat\w*|samay\w*|homa\w*|homena|homaiḥ|homeṣu|"
            r"guru\w*|mantr\w*|mudr\w*|heruk\w*|hevajr\w*|yogin\w*|trailokyavijay\w*|"
            r"bali\w*|tathāgat\w*|sugat\w*)\b",
            low,
        )
    )


def _is_excluded_by_context(norm_line: str, pos: int, end: int, exclusions: tuple[str, ...]) -> bool:
    if not exclusions:
        return False
    window_start = max(0, pos - 6)
    window_end = min(len(norm_line), end + 6)
    snippet = norm_line[window_start:window_end]
    for exc in exclusions:
        norm_exc = normalize_zh(exc)
        idx = 0
        while True:
            found = snippet.find(norm_exc, idx)
            if found == -1:
                break
            abs_s = window_start + found
            abs_e = abs_s + len(norm_exc)
            if abs_s <= pos and end <= abs_e:
                return True
            idx = found + 1
    return False


def _line_has_mantra_context(lines: list[str], line_idx_0: int, norm_line: str) -> bool:
    if any(h in norm_line for h in _MANTRA_ZH_HINTS):
        return True
    for neighbor in (line_idx_0 - 1, line_idx_0 + 1):
        if 0 <= neighbor < len(lines):
            nb = normalize_iso15919_to_iast(lines[neighbor]).lower()
            if any(k in nb for k in ("oṃ", "svāhā", "hūṃ", "phaṭ", "tadyathā", "mantra", "dhāraṇī")):
                return True
    return False


def _find_preceding_sanskrit_lines(lines: list[str], zh_idx_0: int) -> str:
    skt_parts: list[str] = []
    k = zh_idx_0 - 1
    while k >= 0:
        ln = lines[k].strip()
        if not ln or ln.startswith("#"):
            break
        if ln.startswith(">"):
            k -= 1
            continue
        if not _has_cjk(ln) and _has_sanskrit_latin(ln):
            skt_parts.append(normalize_iso15919_to_iast(ln))
        elif _has_cjk(ln):
            break
        k -= 1
    skt_parts.reverse()
    return " ".join(skt_parts)


def _strip_negative_spans(low_skt: str, neg_patterns: tuple[str, ...]) -> str:
    masked = low_skt
    for npat in neg_patterns:
        masked = re.sub(npat, lambda m: " " * len(m.group(0)), masked, flags=re.IGNORECASE)
    return masked


def _match_skt_patterns(low_skt: str, patterns: tuple[str, ...]) -> str | None:
    for pat in patterns:
        m = re.search(pat, low_skt, flags=re.IGNORECASE)
        if m:
            return m.group(0)
    return None


def audit_terminology(
    text: str,
    *,
    custom_rules_path: str | Path | None = None,
    check_bilingual_alignment: bool = True,
    check_consistency: bool = True,
) -> list[TermMatch]:
    """Audit translation draft against Tang-Song canonical terminology rules in linear O(N) time."""
    rules = load_terminology(custom_rules_path)
    matches: list[TermMatch] = []

    standard_rules = [r for r in rules if r.rule_type in ("standard", "orthography")]
    conditional_rules = [r for r in rules if r.rule_type == "conditional"]

    # Map normalized forbidden term -> rule (longest-first regex alternation avoids O(N^2) scanning)
    term_to_rule: dict[str, TermRule] = {}
    for rule in standard_rules:
        for bad in rule.forbidden_zh:
            if bad:
                nbad = normalize_zh(bad)
                term_to_rule.setdefault(nbad, rule)

    sorted_bad_terms = sorted(term_to_rule.keys(), key=len, reverse=True)
    combined_bad_re = (
        re.compile("|".join(re.escape(t) for t in sorted_bad_terms)) if sorted_bad_terms else None
    )

    lines = text.splitlines()

    for line_idx_0, raw_line in enumerate(lines):
        line_num = line_idx_0 + 1
        stripped = raw_line.strip()
        if not stripped or not _has_cjk(raw_line) or stripped.startswith(">"):
            continue

        norm_line = normalize_zh(raw_line)

        if combined_bad_re is not None:
            cursor = 0
            n_len = len(norm_line)
            while cursor < n_len:
                m_bad = combined_bad_re.search(norm_line, cursor)
                if m_bad is None:
                    break
                pos, end = m_bad.start(), m_bad.end()
                norm_bad = m_bad.group(0)
                rule = term_to_rule[norm_bad]

                if _is_excluded_by_context(norm_line, pos, end, rule.exclude_contexts) or (
                    rule.require_mantra_context and not _line_has_mantra_context(lines, line_idx_0, norm_line)
                ):
                    cursor = pos + 1
                    continue

                cursor = end
                orig_matched = raw_line[pos:end]
                label = "正字/体例提示" if rule.severity == "info" else "名相规约核查"
                matches.append(
                    TermMatch(
                        rule_id=rule.rule_id,
                        severity=rule.severity,
                        line=line_num,
                        column=pos + 1,
                        matched_text=orig_matched,
                        preferred_zh=rule.preferred_zh,
                        sanskrit_iast=rule.sanskrit_iast,
                        citation=rule.citation,
                        attestation=rule.attestation,
                        period=rule.period,
                        message_zh=(
                            f"{label}：检出「{orig_matched}」，推荐作「{rule.preferred_zh}」"
                            f"（原语：{rule.sanskrit_iast}；书证：{rule.citation}）。{rule.rationale_zh}"
                        ),
                        message_en=(
                            f"Term audit: '{orig_matched}' -> recommended '{rule.preferred_zh}' "
                            f"(Sanskrit: {rule.sanskrit_iast}; source: {rule.citation}). {rule.rationale_en}"
                        ),
                    )
                )

        # Conditional rules
        skt_above = _find_preceding_sanskrit_lines(lines, line_idx_0)
        if skt_above:
            low_skt = skt_above.lower()
            for crule in conditional_rules:
                if _match_skt_patterns(low_skt, crule.sanskrit_patterns) is None:
                    continue
                if crule.sanskrit_negative_patterns and _match_skt_patterns(
                    low_skt, crule.sanskrit_negative_patterns
                ):
                    continue
                for bad in crule.forbidden_zh:
                    norm_bad = normalize_zh(bad)
                    pos = norm_line.find(norm_bad)
                    if pos != -1 and not any(normalize_zh(acc) in norm_line for acc in crule.accepted_zh):
                        orig_matched = raw_line[pos : pos + len(norm_bad)]
                        matches.append(
                            TermMatch(
                                rule_id=crule.rule_id,
                                severity=crule.severity,
                                line=line_num,
                                column=pos + 1,
                                matched_text=orig_matched,
                                preferred_zh=crule.preferred_zh,
                                sanskrit_iast=crule.sanskrit_iast,
                                citation=crule.citation,
                                attestation=crule.attestation,
                                period=crule.period,
                                message_zh=(
                                    f"梵汉对齐核查：上行梵文含「{crule.sanskrit_iast}」而无母义词根，本行作「{orig_matched}」，"
                                    f"建议核查是否宜译为「{crule.preferred_zh}」。{crule.rationale_zh}"
                                ),
                                message_en=(
                                    f"Conditional alignment check: Sanskrit has '{crule.sanskrit_iast}', Chinese has '{orig_matched}'; "
                                    f"consider '{crule.preferred_zh}'. {crule.rationale_en}"
                                ),
                            )
                        )

    # Bilingual adjacent-line alignment hints
    if check_bilingual_alignment:
        already_flagged = {(m.line, m.rule_id) for m in matches}
        for line_idx_0, raw_line in enumerate(lines):
            stripped = raw_line.strip()
            if not stripped or stripped.startswith((">", "#")) or not _has_cjk(raw_line):
                continue
            skt_above = _find_preceding_sanskrit_lines(lines, line_idx_0)
            if not skt_above:
                continue
            low_skt = skt_above.lower()
            norm_zh = normalize_zh(raw_line)
            line_num = line_idx_0 + 1

            for rule in standard_rules:
                if not rule.sanskrit_patterns or (line_num, rule.rule_id) in already_flagged:
                    continue
                target_skt = (
                    _strip_negative_spans(low_skt, rule.sanskrit_negative_patterns)
                    if rule.sanskrit_negative_patterns
                    else low_skt
                )
                hit_skt = _match_skt_patterns(target_skt, rule.sanskrit_patterns)
                if hit_skt is None:
                    continue

                norm_zh_compact = re.sub(r"[\s\u3000]+", "", norm_zh)
                zh_for_single = norm_zh.replace("印度", "") if rule.rule_id == "TANG004" else norm_zh
                has_accepted = any(
                    (normalize_zh(a) in zh_for_single)
                    or (len(a) >= 3 and re.sub(r"[\s\u3000]+", "", normalize_zh(a)) in norm_zh_compact)
                    for a in rule.accepted_zh
                )

                has_forbidden = any(normalize_zh(b) in norm_zh for b in rule.forbidden_zh if b)
                if not has_accepted and not has_forbidden:
                    matches.append(
                        TermMatch(
                            rule_id=rule.rule_id,
                            severity="info",
                            line=line_num,
                            column=1,
                            matched_text=hit_skt,
                            preferred_zh=rule.preferred_zh,
                            sanskrit_iast=rule.sanskrit_iast,
                            citation=rule.citation,
                            attestation=rule.attestation,
                            period=rule.period,
                            message_zh=(
                                f"梵汉对勘提示：上行梵本见「{hit_skt}」（{rule.sanskrit_iast}），"
                                f"本行汉译未见定名「{rule.preferred_zh}」，请核查是否异译或省译。"
                            ),
                            message_en=(
                                f"Alignment note: preceding Sanskrit contains '{hit_skt}' ({rule.sanskrit_iast}), "
                                f"while canonical rendering '{rule.preferred_zh}' was not found on this Chinese line."
                            ),
                        )
                    )

    # Intra-document translation stratum consistency check (stripping longer compounds like 三昧耶 / 比丘尼 first)
    if check_consistency:
        for cid, skt_term, tang_form, old_form, strip_compounds in CONSISTENCY_PAIRS:
            tang_line: int | None = None
            old_line: int | None = None
            old_col = 1
            for idx_0, raw_ln in enumerate(lines):
                if raw_ln.strip().startswith(">"):
                    continue
                n_ln = normalize_zh(raw_ln)
                scrubbed = n_ln
                for comp in strip_compounds:
                    scrubbed = scrubbed.replace(comp, "　" * len(comp))
                if tang_line is None and tang_form in scrubbed:
                    tang_line = idx_0 + 1
                if old_line is None and old_form in scrubbed:
                    old_line = idx_0 + 1
                    old_col = scrubbed.find(old_form) + 1
            if tang_line is not None and old_line is not None:
                matches.append(
                    TermMatch(
                        rule_id=cid,
                        severity="info",
                        line=old_line,
                        column=old_col,
                        matched_text=old_form,
                        preferred_zh=tang_form,
                        sanskrit_iast=skt_term,
                        citation="同稿新旧译系一致性核查",
                        attestation="style_preference",
                        period="Tang",
                        message_zh=(
                            f"译系一致性提示：稿内同时出现唐代新译「{tang_form}」（第 {tang_line} 行）与旧译"
                            f"「{old_form}」（第 {old_line} 行，原语 {skt_term}），统稿时宜统一译例。"
                        ),
                        message_en=(
                            f"Consistency note: draft mixes Tang rendering '{tang_form}' (line {tang_line}) "
                            f"and earlier rendering '{old_form}' (line {old_line}) for '{skt_term}'."
                        ),
                    )
                )

    matches.sort(key=lambda m: (m.line, m.column, m.rule_id))
    return matches
