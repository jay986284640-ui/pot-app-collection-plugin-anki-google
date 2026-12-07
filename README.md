# Pot 生词本插件 · Anki + Google 翻译

点击 Pot 翻译窗口的收藏图标，选择 **Anki · Google 翻译**。插件独立请求 Google 翻译，再通过本机 AnkiConnect 写入指定牌组。

| 原文 | Front | Back |
| --- | --- | --- |
| 英文单词（如 `apple`、`don't`、`well-known`） | 选中的单词 | 音标、中文译文和按词性分组的释义、最多三条例句，按服务返回内容展示 |
| 句子、短语或多行文本 | 原文 | Google 译文 |

默认英译简中。单词按单个拉丁字母词判断，允许撇号和连字符，查词时忽略外围标点。音标取自 Google 翻译，缺失时省略。Google 缺少英文例句时会按需请求 Free Dictionary API。词典返回的来源和许可链接记录在 Back 字段的 HTML 注释中。两者都缺少的字段会省略；Google 没有返回译文时不会写入。

## 安装

1. 在 Anki 桌面版打开 **工具 → 插件 → 获取插件**，安装 [AnkiConnect](https://ankiweb.net/shared/info/2055492159)（代码 `2055492159`）。重启 Anki 并保持打开。
2. 在 Pot 的 **服务设置 → 生词本服务**中安装 `plugin.pot-anki-google.potext`，添加并启用 **Anki · Google 翻译**。
3. 在该服务中填写 Anki 牌组的完整名称，例如 `English::Vocabulary`。留空默认 `Default`，目标牌组不存在时会自动创建。端口默认 `8765`，设置过 AnkiConnect API Key 时填写同一个值。
4. 笔记类型默认 `Basic`，字段默认 `Front` 和 `Back`。如果 Anki 显示为「基础」「正面」「背面」，请在插件中填写 Anki 实际显示的名称。所选类型的卡片模板应在问题面展示正面字段，并在答案面展示背面字段。
5. 在 Pot 中翻译 `apple` 和 `I have an apple.`，分别点击这个插件的收藏图标。在 Anki 的「浏览」窗口按牌组查看生成的笔记，可用 `tag:pot` 筛选。

## 服务与构建

Google 请求使用 Pot 内置 Google 翻译所用的网页端点，无需 API Key，词典字段与接口可用性取决于上游。如果遇到 HTTP 429，请稍后重试，或在 Pot 中使用能正常访问 Google 翻译的网络。可在插件设置中关闭英文词典补齐。插件仅向 Google 发送选中的文本，补齐时仅向词典发送单词。AnkiConnect 请求和可选 API Key 仅发送到本机。

使用 Node.js 运行 `node --test test.cjs`。重新打包时运行 `zip plugin.pot-anki-google.potext main.js info.json anki.svg LICENSE`，这几个文件应直接位于 ZIP 根目录。

参考 [Pot 官方生词本模板](https://github.com/pot-app/pot-app-collection-plugin-template) 的入口、插件清单和图标，以及 [Pot Google 翻译实现](https://github.com/pot-app/pot-desktop/blob/594d32ede96acd106b0256deaa8bb440ffcdff40/src/services/translate/google/index.jsx) 的端点与返回格式。许可证见 LICENSE。
