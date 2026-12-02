# Kysoul 个人网站

杨添富（Kysoul）的公开个人网站：**https://kysoul.me**

原生 HTML、CSS 和 JavaScript 的静态多页站点，首页按需加载本地 Three.js 模块，采用无构建步骤的静态目录，
正式托管目标是 GitHub Pages（分支根目录发布，`CNAME` 为 `kysoul.me`）。

---

## 本地预览

站点是纯静态的，任何静态文件服务器都能跑。仓库里推荐用 Python 自带的：

```bash
cd kysoul-web
python3 -m http.server 4173 --bind 127.0.0.1
```

然后打开 <http://127.0.0.1:4173/index.html>。

只监听 `127.0.0.1`（回环），不对外暴露端口。需要换端口就改命令里的 `4173`。

## 页面

站点是一本作品集：首页就是作品陈列，每件作品一个独立页面。

| 路径 | 内容 |
|---|---|
| `/index.html` | 首页：封面（巨型品牌字压在自摄全景上，带涡流特效）→ 往下滚，K 居中，余下字母沿内圈绕行、裂成玻璃，四件作品绕中央 K，在上方和下方交替停靠 → 简短的关于、页脚邮箱 |
| `/work/eclipse.html` | 作品 01 · 日食加载动画（可直接全屏播放） |
| `/work/vortex.html` | 作品 02 · 涡流像素化着色器（可直接交互） |
| `/legacy/index.html` | 作品 03 · **2025 版封面存档**：旧版的完整实现（日食加载、涡流着色器、曲线 SVG 导航） |
| `/work/fuji.html` | 作品 04 · 富士山全景（摄影） |
| `/404.html` | 自定义 404 |

原来的 `/about.html`、`/resume.html`、`/work.html`、`/contact.html` 与 `/push/` 已移除。

## 目录

```
css/            tokens.css（设计变量）· base.css（重置/站头尾）· home.css（首页）· page.css（作品页/404）· showcase.css（演示台）
js/             parallax.js（全站视差滚动）· home.js（首页封面涡流）· orbit.js / orbit-gallery.js（字母、玻璃和作品展厅）——三者都是渐进增强
                gallery-progress.js（展厅右下角的日食进度盘）· smooth-wheel.js（首页：分格鼠标滚轮的平滑滚动）
                showcase.js（日食与涡流两个作品页共用）
fonts/          Blanquotey.woff（自托管，仅用于品牌字）
assets/photos/  响应式派生图（AVIF/WebP/JPEG，960/1600/2400 三档）+ OG 封面
assets/works/   作品陈列用的封面图（日食、涡流、2025 版封面的实际运行截图）
assets/favicon/ 图标与 site.webmanifest
tools/          build-images.py：从站外原图生成 assets/photos 的派生图
legacy/         旧版封面存档（基线 5cee5de 原样导出；只把原图换成派生图，加 noindex 与返回入口）
```

## 作品卡面

八张卡面在 [`dev/faces/`](./dev/faces/index.html) 里按成品像素排版（一张卡一个主体，卡面上不放字），
再由脚本拍成站点实际使用的两套图：`assets/exhibits/`（首页 3D 卡片的贴图，也是作品页的分享图）
和 `assets/cards/finished/`（没有脚本或开启「减少动态效果」时的静态网格）。

```bash
python3 -m http.server 4173 --bind 127.0.0.1    # 先在仓库根目录起本地服务
node tools/print-card-faces.mjs                  # 重拍全部（需要 Node 22+ 和本机 Chrome）
node tools/print-card-faces.mjs --only vortex    # 只重拍一张
```

卡面的默认工艺是 `gloss`（`js/cards/face-finishes.js`）：一层清漆反光加一圈烫线，不改动画面本身的颜色。
旧的全息与烫印仍然保留，可用 `?studyFace=holo-ribbon` 等参数在首页对比。改了卡面图记得同步
`index.html` 里图片地址后面的 `?v=` 版本号。

## 图片派生

原始素材（91.6 MB 的全景原图）**不在仓库工作树里**，也不在发布产物里。
它们保存在仓库之外的 `../_materials/originals/`，同时永久保留在基线提交 `5cee5de` 中。

重新生成站点用的图片：

```bash
python3 -c "import PIL; print(PIL.__version__)"   # 需要 Pillow >= 11.3（AVIF 写入）
python3 tools/build-images.py                     # 写入 assets/photos
python3 tools/build-images.py --report            # 只打印尺寸清单，不写文件
```

素材目录可用环境变量覆盖：`KYSOUL_MATERIALS=/path/to/originals python3 tools/build-images.py`。

## 设计原则（给未来的自己）

- **只有一个大字**：首页的大字只留给封面的 Kysoul，其余标题用系统无衬线的普通字号（不用宋体）；
  展厅随滚动从暖白经过灰紫，逐渐进入夜色。不跟随系统深色。
- **视差滚动**：给元素写 `data-speed`，`js/parallax.js` 只写一个 CSS 变量 `--py`，由样式决定怎么位移。
  封面里字比照片走得慢；作品图在自己的框里滑动，文字以另一个速度漂移。开启「减少动态效果」时不运行。
- **封面**：巨型 Kysoul 字撑满视口宽度、下缘压进照片，字面在雪、天空和山体上均为纯黑。
- **滚动展厅**沿用原有标题、山景和四个作品链接。K 从字标脱离居中，其他字母沿内圈下行，途中五字错开裂解，沿原笔画断口散成玻璃。四件作品沿外圈先后靠近。01、03 在中央 K 上方减速，02、04 在 K 下方减速，其他作品继续绕行。五块独立瓦楞与波纹瓦楞、透镜、波浪和锤纹玻璃在前后两条倾斜椭圆上持续环绕。封面和三维字母的正面同为纯黑，开裂的笔画逐渐转成玻璃。玻璃、作品图、字母共享三维深度，玻璃采样一次背景捕获。作品的标题与可点击区域随图像投影定位，键盘聚焦会把对应作品带到面前。
- **进度是一场日食**（`js/gallery-progress.js`）：展厅右下角的进度盘里，月亮随滚动切进朱红色的太阳，看到最后一件作品时正好食甚。外圈每个刻度是一件作品，点一下跳过去。
- **鼠标滚轮**（`js/smooth-wheel.js`）：只接管能确认是分格滚轮的输入，把每一格变成一段滑行；触控板和认不出来的输入保持浏览器原生滚动。
- **页面上不放操作提示**：封面、展厅和作品页都不写「移动指针」「点这里」之类的说明，出错或降级时才给提示。
- **静态和低动态模式**保留原生作品网格。展厅只在滚动、尺寸或可见状态改变时更新，窄屏减少玻璃层数并降低渲染分辨率。
- 关键滚动位置的实拍与窄屏对照见 [首页验收画面](./dev/home-review/index.html)。材质单项与参数见 [玻璃实验室](./dev/glass/index.html)。
- **内容先行**：品牌、介绍、作品必须直接存在于 HTML，不依赖脚本或 WebGL 才可见。
- **特效是渐进增强**：首页封面的涡流（`js/home.js`）只在有鼠标、WebGL 可用且未开启「减少动态效果」时启用；
  日食与完整涡流在各自的作品页里由点击触发。
- **图片按需**：照片走 `<picture>` + `srcset` + 明确的 `width/height`，作品页的非首屏图片 `loading="lazy"`
  （首页螺旋上的四张缩略图在固定定位的场景里，懒加载会来不及，所以直接加载）。
- **可访问性下限**：点击区 ≥44px、键盘焦点可见、对比度 ≥4.5:1、尊重 `prefers-reduced-motion`。
- **不引入框架**：原生 HTML + CSS + 少量 JavaScript，没有构建步骤。

## 发布

正式发布走 GitHub Pages 的现有流程，**本分支不推送到远端、不触发部署**。
发布步骤、构建产物核对与回滚方式见 `../docs/04-部署与回滚.md`。
