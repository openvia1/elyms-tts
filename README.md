# 曳尔沐书房

在线阅读、听书和查看原书插图。[进入书架](https://openvia1.github.io/elyms-tts/books/)

| 书目 | 作者 | 译者 | 中文版出版方 | 章目 | 有声 |
| --- | --- | --- | --- | ---: | ---: |
| 《信息简史》 | 詹姆斯·格雷克 | 高博 | 人民邮电出版社 | 29 | 17 |
| 《思考，快与慢》 | 丹尼尔·卡尼曼 | 胡晓姣、李爱民、何梦莹 | 中信出版集团 | 51 | 47 |

合成朗读署名为曳尔沐。章目包含扉页、附文等独立页面，带「听书」按钮的章节提供朗读。阅读位置、书签和播放设置保存在浏览器中。

作品、译文、封面和插图的权利归各自权利人所有。书内的版权页和图片署名随正文保留。转载或改编时请遵循对应内容的授权条款。

## 《信息简史》朗读版本

网页朗读采用 R73 校订草稿，共 17 章。128 段朗读为临时选用，仍待验收。网页版由分章 WAV 编码为 32 kHz、单声道、64 kbps MP3。

跟读时间来自音频识别对齐，实际行由浏览器按排版计算。点「回到朗读」可把正在朗读的行居中，手动翻阅可以暂停跟随。旧版听书进度按对应段落迁移，阅读位置和书签继续使用原章节锚点。

## 维护

`main` 分支的 `/docs` 是 GitHub Pages 发布源。`docs/index.html` 进入书架，`docs/.nojekyll` 让 Pages 直接发布静态文件。

- `docs/books/index.html` 的 `catalog` 与同目录的 `catalog.json` 同步。书架用 `chapterHrefs` 从章 ID 找到续读页面。
- 两本书各有一份 `manifest.json`。`readingOrder` 按原书排序，`resources` 列出分章 MP3。`text/` 是正文，`audio/` 是朗读，`timeline/` 是分段时间轴，`images/` 是封面和插图。
- 书目录使用中文全名。章文件用小写英文和连字符，同一章的正文和时间轴共用文件名，例如 `信息简史/text/talking-drums.html` 与 `信息简史/timeline/talking-drums.json`。更新音频时加朗读版本后缀，如 `信息简史/audio/talking-drums-r73.mp3`，并同步更新引用。链接相对于所在文件，中文目录在 URL 中按 UTF-8 编码一次。
- 书架页眉、标签页和收藏图标共用 `docs/books/assets/favicon.png`。更新图标后检查书架和直接打开的章节页。

更新朗读时，从本地生成本章 MP3 和对应时间轴，成组更新 `audio/`、`timeline/`、正文 `page-data` 的逐段时间与时长，以及书目清单与书架的时长。保留该章的公开文件名、章 ID 和段落锚点，使收藏链接和浏览器中的阅读进度能够继续使用。新增章节时，还要补齐 `chapterHrefs`、前后章链接和全书目录。只同步核对过的发布文件。

可用支持 HTTP Range 的静态服务器预览 `docs/`。例如，在仓库根目录运行以下命令，打开 `http://127.0.0.1:8765/books/`。

```sh
npx --yes http-server@14.1.1 docs -a 127.0.0.1 -p 8765 -c-1
```

发布前检查两本书的目录、插图、逐段高亮、播放拖动、前后章、书签及刷新恢复。二次发布还要检查站点总大小和 Git 历史的增长。上线后从实际站点重新验证中文路径、标签页图标和 MP3 的 `206 Partial Content` 响应。[GitHub Pages 使用限制](https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits)
