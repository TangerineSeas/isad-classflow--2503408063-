#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
本地个人化脚本：把仓库中的占位符替换为你的学号、姓名、GitHub 账号。

为什么需要它：
  考试要求仓库名/README/Issue 含学号与姓名，但学号属于个人信息。
  为避免把真实学号、姓名输入公共 AI 服务，文档先使用占位符，
  由你在本机运行本脚本完成替换。

用法：
  python3 tools/personalize.py --id 2503408001 --name 张三 --github zhangsan
  python3 tools/personalize.py --id ... --name ... --github ... \
      --demo-date "2026-12-25 14:00" --demo-room "教学楼 101" --verifier "丁老师"

替换范围：README.md、01–08 文档、CHANGELOG.md、classflow.js、08-AI交互过程证明/*.md。
不会修改 test/ 与 data/ 中的虚构测试数据。

注意：
  1. 运行前先 git commit，便于出错时 git checkout 恢复；
  2. 运行后检查 `grep -rn "{{" *.md classflow.js` 是否还有残留；
  3. 真实学号/姓名只会写入本地文件，不会上传到任何 AI 服务。
"""
import argparse
import pathlib
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent

FILES = [
    "README.md",
    "00-代码勘察笔记.md",
    "00-执行清单.md",
    "01-规划与可行性.md",
    "02-需求分析.md",
    "03-总体设计.md",
    "04-详细设计.md",
    "05-实施成果/README.md",
    "06-测试报告.md",
    "07-部署交付.md",
    "08-AI交互过程证明.md",
    "CHANGELOG.md",
    "classflow.js",
]
EXTRA_GLOBS = ["08-AI交互过程证明/*.md"]


def collect_files():
    files = []
    for rel in FILES:
        p = ROOT / rel
        if p.exists():
            files.append(p)
    for pattern in EXTRA_GLOBS:
        files.extend(sorted(ROOT.glob(pattern)))
    # 去重，保持顺序
    seen = set()
    out = []
    for p in files:
        if p not in seen:
            seen.add(p)
            out.append(p)
    return out


def main():
    parser = argparse.ArgumentParser(description="替换 ClassFlow 仓库中的个人占位符")
    parser.add_argument("--id", dest="student_id", required=True, help="学号，如 2503408001")
    parser.add_argument("--name", dest="student_name", required=True, help="姓名，如 张三")
    parser.add_argument("--github", dest="github_user", required=True, help="GitHub 账号，如 zhangsan")
    parser.add_argument("--repo-url", default="", help="仓库完整 https 地址；默认由账号与学号拼接")
    parser.add_argument("--demo-date", default="", help='现场演示时间，如 "2026-12-25 14:00"')
    parser.add_argument("--demo-room", default="", help="现场演示地点")
    parser.add_argument("--verifier", default="", help="验证人")
    args = parser.parse_args()

    student_id = args.student_id.strip()
    student_name = args.student_name.strip()
    github_user = args.github_user.strip().lstrip("@")
    if not student_id or not student_name or not github_user:
        print("学号、姓名、GitHub 账号不能为空", file=sys.stderr)
        return 2

    repo_url = args.repo_url.strip() or "https://github.com/%s/isad-classflow-%s" % (github_user, student_id)
    mapping = {
        "{{STUDENT_ID}}": student_id,
        "{{STUDENT_NAME}}": student_name,
        "{{GITHUB_USER}}": github_user,
        "{{REPO_URL}}": repo_url,
    }
    optional = {
        "{{DEMO_DATE}}": args.demo_date.strip(),
        "{{DEMO_ROOM}}": args.demo_room.strip(),
        "{{VERIFIER}}": args.verifier.strip(),
    }
    mapping.update({k: v for k, v in optional.items() if v})

    total = 0
    changed_files = 0
    for p in collect_files():
        try:
            text = p.read_text(encoding="utf-8")
        except UnicodeDecodeError:
            continue
        original = text
        count = 0
        for key, value in mapping.items():
            if key in text:
                count += text.count(key)
                text = text.replace(key, value)
        if text != original:
            p.write_text(text, encoding="utf-8")
            changed_files += 1
            total += count
            print("  已更新 %-40s %d 处" % (p.relative_to(ROOT), count))

    print("\n替换完成：%d 个文件，共 %d 处。" % (changed_files, total))
    print("仓库地址：%s" % repo_url)

    leftovers = []
    for p in collect_files():
        try:
            text = p.read_text(encoding="utf-8")
        except UnicodeDecodeError:
            continue
        if "{{" in text:
            leftovers.append(str(p.relative_to(ROOT)))
    if leftovers:
        print("\n仍有占位符的文件：")
        for name in leftovers:
            print("  - " + name)
        print("请手动检查；如果是不需要替换的说明文字，可保留。")
    else:
        print("占位符检查：无残留。")

    print("\n下一步：")
    print("  1) git diff 检查替换结果；")
    print("  2) 创建 GitHub public 仓库 isad-classflow-%s 并 push；" % student_id)
    print("  3) 按 07-部署交付.md 完成现场演示与 Issue 提交。")
    return 0


if __name__ == "__main__":
    sys.exit(main())
