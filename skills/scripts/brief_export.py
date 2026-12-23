"""Offline DSH / WorkBuddy brief checkpoint. Only the host may call MCP."""
import argparse
from datetime import datetime, timedelta, timezone
import json
import os
from pathlib import Path
import re
import tempfile


STOPS = {"quota": "额度受限", "error": "工具调用失败", "scope": "用户限定范围",
         "interrupted": "中断", "unknown": "停止原因未知"}
QUOTAS = {"records": "当日明细额度不足", "monthly_records": "本期明细额度不足",
          "service_monthly_records": "服务明细容量不足", "unknown": "可用额度不足"}


def _count(value):
    return type(value) is int and value >= 0


def _code(result):
    company = result.get("company")
    return result.get("stock_code") or (company.get("stock_code") if isinstance(company, dict) else None)


def _version(result):
    return (result.get("version"), result.get("grant_revision"), result.get("as_of"),
            result.get("coverage", {}).get("grant_as_of"))


def _check(pages, total, withheld):
    """Validate the contiguous prefix only. A null cursor alone proves nothing."""
    seen = set()
    offset = 0

    def status(issue=None, cursor=None):
        return dict(saved=len(seen), total=total, next_offset=cursor, issue=issue)

    if not _count(total):
        return status("汇总缺失")
    if withheld:
        return status("服务未返回明细")
    if not pages:
        return status("缺首屏")
    for page, rows in pages:
        if (offset is None or not _count(page.get("offset")) or page["offset"] != offset
                or not _count(page.get("total")) or page["total"] != total):
            return status("页序或总量不一致")
        if not isinstance(rows, list) or page.get("returned", len(rows)) != len(rows):
            return status("页内明细数量不符")
        numbers = [r.get("application_no") for r in rows]
        if any(not isinstance(n, str) or not n.strip() for n in numbers):
            return status("申请号缺失")
        seen.update(n.strip() for n in numbers)
        end = offset + len(rows)
        if len(seen) != end or end > total:
            return status("申请号重复或数量超限")
        if "next_offset" not in page:
            return status("缺少下一页标记")
        offset = page["next_offset"]
        if offset is None:
            if end != total:
                return status("提前结束")
        elif not _count(offset) or offset != end or not rows or end >= total:
            return status("下一页位置异常")
    return status(cursor=offset)


def _is_brief(r, company):
    return _code(r) == company and (
        "patent_page" in r or "granted_pages" in r or r.get("query") == "company_research_brief")


def inspect_brief(data, company, grants_only=False):
    if (data.get("schema_version") != "2.0" or not isinstance(data.get("results"), list)
            or not isinstance(data.get("limitations"), list)
            or not all(isinstance(s, str) for s in data["limitations"])):
        raise ValueError("检索数据格式错误")
    results = [r for r in data["results"] if _is_brief(r, company)]
    if not results:
        raise ValueError("缺少指定公司的简报首屏")
    first = results[0]
    if len(results) > 1 and any(r.get("details_withheld") for r in results):
        raise ValueError("仅有汇总的首屏不能混入已保存页，保留原断点")
    total = first["scale"]["application_count"]
    version = _version(first)
    if not any(version):
        raise ValueError("缺少授权版本或覆盖日期")
    grants, apps = [], []
    app_total = app_date = None
    legacy = "granted_pages" in first
    for r in results:
        if _version(r) != version or r["scale"]["application_count"] != total:
            raise ValueError("授权版本或汇总变化，禁止拼接")
        a = r.get("application_publications")
        # An A continuation also contains an empty offset-0 B placeholder.
        if "granted_pages" in r:
            grants.extend((p["page"], p["items"]) for p in r["granted_pages"])
        elif not (a and a.get("offset")):
            grants.append((r["patent_page"], r["scope"]["evidence_sample"]))
        elif r is first or r["scope"]["evidence_sample"]:
            raise ValueError("公开申请续页与授权页混用")
        if a is None or a.get("available") is False:
            continue
        count = a["counts"]["all"]
        if not apps:
            app_total, app_date = count, a.get("publication_as_of")
        if a.get("publication_as_of") != app_date or count != app_total:
            raise ValueError("公开申请覆盖日期或汇总变化，禁止拼接")
        if not legacy and ("items_total" not in a or (count and not app_date)):
            raise ValueError("公开申请缺明细总数或覆盖日期")
        page = dict(a, total=a.get("items_total", count))
        if legacy and "offset" not in a and "next_offset" not in a and len(a["items"]) == count:
            page.update(offset=0, next_offset=None)
        apps.append((page, a["items"]))

    withheld = any(r.get("details_withheld") for r in results)
    streams = {"B": _check(grants, total, withheld)}
    if apps or not grants_only:
        streams["A"] = _check(apps, app_total, withheld)
    request = None
    for kind, stream in streams.items():
        cursor = stream["next_offset"]
        if cursor is not None:
            request = {"company": company, "format": "json"}
            if kind == "B":
                request.update(patent_offset=cursor)
            else:
                request.update(include_applications=True, application_offset=cursor)
            break
    # Historical grouped exports lost release identifiers. Diagnose, never splice a fresh page.
    if not (version[0] or version[1]):
        streams["B"]["issue"] = streams["B"]["issue"] or "缺版本标识，需同版重查"
        request = None
    if any(s["issue"] and s["total"] is not None for s in streams.values()):
        request = None
    complete = not request and all(not s["issue"] for s in streams.values())
    return dict(complete=complete, streams=streams, next_request=request)


def mark_gaps(data, company, state, reason):
    prefix = f"[简报 {company} "
    gaps = data["limitations"]
    gaps[:] = [g for g in gaps if not g.startswith(prefix)]
    for kind, s in state["streams"].items():
        if not s["issue"] and s["next_offset"] is None:
            continue
        total, saved = s["total"], s["saved"]
        count = f"{saved}/{total}，尚缺 {total-saved} 件" if _count(total) and total >= saved else f"{saved} 件，总量待核"
        cursor = s["next_offset"] if s["next_offset"] is not None else "不可用"
        gaps.append(f"{prefix}{kind}] 未取全，已核对 {count}，next_offset={cursor}，{s['issue'] or reason}。")


def quota_notice(company, state, scope, reset_at):
    # Only use a timestamp supplied by the service. A billing cycle may not follow calendar months.
    reset = "刷新时间未确认，请先查询剩余额度"
    if reset_at:
        stamp = datetime.fromisoformat(reset_at.replace("Z", "+00:00"))
        beijing = timezone(timedelta(hours=8))
        local = stamp.astimezone(beijing) if stamp.tzinfo else stamp.replace(tzinfo=beijing)
        reset = f"预计北京时间 {local:%Y-%m-%d %H:%M} 刷新"
    counts, positions = [], []
    for kind, s in state["streams"].items():
        label = "授权" if kind == "B" else "公开申请"
        if _count(s["total"]):
            missing = s["total"] - s["saved"]
            gap = f"，尚缺 {missing} 件" if missing > 0 else ""
            counts.append(f"{label}已核对 {s['saved']}/{s['total']} 件{gap}")
        if s["next_offset"] is not None:
            positions.append(f"{label}从第 {s['next_offset'] + 1} 件起")
    if state["next_request"]:
        step = (f"核对版本和已保存件数后只补缺页（{'、'.join(positions)}），去重核对总数并另存。"
                "版本变化或断点失效时先告诉我，不要拼接。")
    else:
        step = "没有有效续页位置，请先核实能否重新查询，说明是否重新计量，等我确认后再查。"
    command = f"请用全量专利情报续查 {company} 的专利清单。读取上次的 JSON，先查额度。{step}"
    summary = "，".join(counts) or "已取件数待核对"
    return (f"{company} 专利 JSON 未取全，{QUOTAS[scope]}。{summary}。{reset}。"
            f"额度恢复后发送「{command}」。新会话请附上原 JSON。")


def save(path, data):
    # A failed write must leave the previous checkpoint intact.
    f = tempfile.NamedTemporaryFile(dir=path.parent, delete=False, mode="w", encoding="utf-8")
    temp = Path(f.name)
    try:
        with f:
            json.dump(data, f, ensure_ascii=False, allow_nan=False)
        os.replace(temp, path)
    finally:
        temp.unlink(missing_ok=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("file", type=Path)
    parser.add_argument("company", type=str)
    action = parser.add_mutually_exclusive_group()
    action.add_argument("--append", type=Path, help="one unwrapped structuredContent from company_research_brief")
    action.add_argument("--stop", choices=STOPS)
    parser.add_argument("--quota-scope", choices=QUOTAS, default="unknown")
    parser.add_argument("--reset-at", help="Service reset time, ISO 8601 or Beijing local time")
    parser.add_argument("--grants-only", action="store_true")
    args = parser.parse_args()
    if not re.fullmatch("[0-9]{6}", args.company):
        parser.error("公司代码必须为六位数字")
    try:
        data = json.loads(args.file.read_text("utf-8-sig"))
        if args.append:
            page = json.loads(args.append.read_text("utf-8-sig"))
            if (_code(page) != args.company or "patent_page" not in page or "scope" not in page
                    or "granted_pages" in page or "trial" in page or "availability" in page):
                raise ValueError("仅接受同公司脱敏简报原页")
            # A withheld first page has no cursor. A confirmed fresh first page may replace
            # just that placeholder, never a previously saved detail page or another company.
            previous = [r for r in data["results"] if _is_brief(r, args.company)]
            if len(previous) == 1 and previous[0].get("details_withheld") and not page.get("details_withheld"):
                old = previous[0]
                if (_version(old) != _version(page) or old["scale"]["application_count"] != page["scale"]["application_count"]
                        or old["scope"]["evidence_sample"] or old.get("application_publications", {}).get("items")
                        or page["patent_page"]["offset"] != 0):
                    raise ValueError("首屏版本、明细或位置不符，保留原文件")
                if old.get("application_publications", {}).get("available"):
                    a, b = old["application_publications"], page["application_publications"]
                    if (a["items_total"], a["publication_as_of"]) != (b["items_total"], b["publication_as_of"]):
                        raise ValueError("公开申请首屏发生变化，保留原文件")
                data["results"].remove(old)
            data["results"].append(page)
        state = inspect_brief(data, args.company, args.grants_only)
        if args.append or args.stop:
            if args.append and not page.get("details_withheld"):
                for kind, stream in state["streams"].items():
                    if stream["issue"] and (kind == "B" or stream["total"] is not None):
                        raise ValueError(f"{kind} 页校验失败，{stream['issue']}，保留原断点")
            mark_gaps(data, args.company, state, STOPS.get(args.stop, "待续取"))
            if args.stop == "quota" and not state["complete"]:
                state["notice"] = quota_notice(args.company, state, args.quota_scope, args.reset_at)
                data["limitations"].append(f"[简报 {args.company} 额度] {state['notice']}")
            save(args.file, data)
        if args.stop:
            state["next_request"] = None
        print(json.dumps(state, ensure_ascii=False))
    except (OSError, ValueError, TypeError, AttributeError, KeyError) as exc:
        parser.error(str(exc))


if __name__ == "__main__":
    main()
