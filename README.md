# Muse Grammar Notes · 英语语法复习库

面向河南专升本备考与 AI Agent（Meta Muse）增量维护的轻量级、本地优先、确定性英语语法笔记编译系统。

- **内容层（Markdown）**：`notes/*.md` 遵循 [`SKILL.md`](SKILL.md) 规范，结构化沉淀 11 大基础语法专题（音标、名词、代词、数词、冠词、动词、疑问句与句型、形容词与副词、介词、连词、时态与被动语态），统一包含 `[!why]` 底层逻辑、`[!trap]` 考试易错坑、`[!mnemonic]` 记忆口诀、`[!formula]` 句型公式与 `==...==` 背诵挖空。
- **渲染层（纯静态 HTML）**：构建产物 `dist/` 支持双栏 Markmap 思维导图 + 挖空遮罩背诵、`⌘K / Ctrl+K` 跨专题秒搜、双层本地复习记忆（专题打卡 + 小节 `★` 星标速查）以及 `@media print` 纸质讲义打印，双击 `dist/index.html`（`file://` 协议）亦可离线零报错运行。

---

## 快速开始与常用命令

> 环境要求：Node.js 18+（无需任何构建框架或后端数据库）

```bash
npm install
```

| 命令 | 说明 |
| :--- | :--- |
| `npm run dev` | 构建并在 `http://127.0.0.1:4173` 启动本地热预览服务 |
| `npm run lint` | 扫描 `notes/*.md`，校验 Frontmatter、标题层级、语义块、表格列数与导图节点字数 |
| `npm run build` | 编译生成 `dist/`（含首页、全部专题页与 `dist/search-index.json`） |
| `npm run status` | 查看全库专题入库进度、挖空点数与 `[!why]` / `[!trap]` 统计 |
| `npm run new -- --id 11-clauses --title "三大从句" --summary "定语、状语与名词性从句"` | 自动在 `schema/topics.json` 注册并生成合规新专题骨架 |
| `npm test` | 运行 `tests/toolchain.test.mjs` 全部单元测试 |

---

## 交互复习功能速览

- **严苛魔鬼闯关考场（`gauntlet.html` · AA 魔鬼线性档）**：11 大专题线性逐关解锁（`Stage 00 → Stage 10`，阅读笔记永远自由开放），每关涵盖 **限时四选一闪击（15s）→ 错句排雷（20s）→ 零提示盲打 Boss（25s）** 三重试炼；配备 3 颗心命数制、答错即时弹 `[!why]` 错因诊断并入 `1/3/7 天` 艾宾浩斯错题本、关底「错题复仇清算」、复古印章评级（`S / A / B`）、7 天褪色 5 题保级赛，以及通关 3 关后解锁的 15 题跨章混考。
- **今日 3 步提分闭环 & 跨设备存档同步**：首页顶部串联「清空到期错题 → 通关/保级 1 关 → 速过口诀墙」每日闭环，并支持一键生成/导入跨设备学习存档码（手机 ↔ 电脑 3 秒同步印章与错题）。
- **逐节精背 + 表格单列抽背 + 原位音频跟读**：长专题支持按 `##` 模块逐节聚焦精读并附「刚看完快测 2 题」；大表（如时态语态总表）支持窄屏冻结首列与点击表头单独遮罩任意列；60 条音标/例句 MP3 自动编译至本地并支持原地播放与 `0.8x` 慢速跟读。
- **跨专题秒搜（`⌘K` / `Ctrl+K`）**：首页与任意专题页均可呼出命令面板，输入中英文关键词（如 `hospital`、`university`、`for sb`、`主将从现`），使用 `↑` / `↓` / `Enter` 直达对应小节并闪烁定位。
- **背诵遮罩自测（快捷键 `M`）与双层复习记忆**：支持标准/深度双档遮罩、专题打卡及小节 `★` 星标速查，并内置 `@media print` 黑白纸质讲义打印。

---

## GitHub Pages 一键发布

仓库已内置 [`.github/workflows/deploy.yml`](.github/workflows/deploy.yml)，推送至 `main` 分支后自动执行 `npm run lint` 与 `npm run build` 并发布 `dist/` 到 GitHub Pages：

```bash
git remote add origin <你的 GitHub 仓库地址>
git push -u origin main
```

随后在 GitHub 仓库 `Settings → Pages → Build and deployment` 中将 Source 设为 **GitHub Actions** 即可获得在线复习地址。

---

## 移交给 Meta Muse 接管的 3 步标准话术

后续拍了新手写笔记照片时，无需手动排版，直接把照片发给 Meta Muse 并附带以下话术（也可在网页首页点击「＋ 扩展 / 更新笔记」一键生成定制指令）：

1. **先声明规范**：`请先读取仓库根目录的 SKILL.md 和 schema/topics.json。`
2. **明确目标专题**：`我将上传「<专题名>」相关的手写英语语法笔记照片，请你按 SKILL.md 规范识图、去重、修正笔误（记入文末 > [!errata]）、补充 > [!why] 底层逻辑并用 ==...== 标出核心考点。`
3. **指定落盘与校验**：`请增量合并到 notes/<topic-id>.md（若为新专题请先在 schema/topics.json 注册），提交前运行 npm run lint 确保 0 错误 0 警告。`
