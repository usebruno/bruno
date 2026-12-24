<br />
<img src="../../assets/images/logo-transparent.png" width="80"/>

### Bruno - 用於探索與測試 API 的開源 IDE。

[![GitHub version](https://badge.fury.io/gh/usebruno%2Fbruno.svg)](https://badge.fury.io/gh/usebruno%2Fbruno)
[![CI](https://github.com/usebruno/bruno/actions/workflows/tests.yml/badge.svg?branch=main)](https://github.com/usebruno/bruno/actions/workflows/tests.yml)
[![Commit Activity](https://img.shields.io/github/commit-activity/m/usebruno/bruno)](https://github.com/usebruno/bruno/pulse)
[![X](https://img.shields.io/twitter/follow/use_bruno?style=social&logo=x)](https://twitter.com/use_bruno)
[![網站](https://img.shields.io/badge/Website-Visit-blue)](https://www.usebruno.com)
[![下載](https://img.shields.io/badge/Download-Latest-brightgreen)](https://www.usebruno.com/downloads)

[English](../../readme.md)
| [Українська](./readme_ua.md)
| [Русский](./readme_ru.md)
| [Türkçe](./readme_tr.md)
| [Deutsch](./readme_de.md)
| [Français](./readme_fr.md)
| [Português (BR)](./readme_pt_br.md)
| [한국어](./readme_kr.md)
| [বাংলা](./readme_bn.md)
| [Español](./readme_es.md)
| [Italiano](./readme_it.md)
| [Română](./readme_ro.md)
| [Polski](./readme_pl.md)
| [简体中文](./readme_cn.md)
| **正體中文**
| [العربية](./readme_ar.md)
| [日本語](./readme_ja.md)
| [ქართული](./readme_ka.md)
| [Nederlands](./readme_nl.md)
| [فارسی](./readme_fa.md)
| [हिन्दी](./readme_hi.md)

Bruno 是一款全新且具創新性的 API 用戶端，旨在徹底改變 Postman 及市面上其他類似工具所代表的現況。

Bruno 會將您的集合（collections）直接儲存在檔案系統上的一個資料夾中。我們使用 [OpenCollection YAML](https://www.opencollection.com/) 來儲存 API 請求的相關資訊。

您可以使用 Git 或任何您選擇的版本控制系統，來協作處理您的 API 集合。

Bruno 僅供離線使用。我們永遠沒有為 Bruno 加入雲端同步功能的計畫。我們重視您的資料隱私，並相信資料應該留在您的裝置上。請[在此](https://github.com/usebruno/bruno/discussions/269)閱讀我們的長期願景。

[下載 Bruno](https://www.usebruno.com/downloads)

📢 觀看我們最近在 India FOSS 3.0 研討會上的演講，請點[這裡](https://www.youtube.com/watch?v=7bSMFpbcPiY)

![bruno](../../assets/images/landing-2-dark.png#gh-light-mode-only)
![bruno](../../assets/images/landing-2-light.png#gh-dark-mode-only) <br /><br />

## 商業版本 ✨

我們的大部分功能都是免費且開源的。
我們致力於在[開源原則與永續發展](https://github.com/usebruno/bruno/discussions/269)之間取得和諧的平衡。

您可以查看我們的[付費版本](https://www.usebruno.com/pricing)，看看是否有其他對您或您的團隊有用的功能！ <br/>

## 目錄

- [安裝](#安裝)
- [Bruno CLI](#bruno-cli)
- [使用 Docker 執行](#使用-docker-執行)
- [功能](#功能)
  - [跨多個平台執行 🖥️](#跨多個平台執行-️)
  - [透過 Git 協作 👩‍💻🧑‍💻](#透過-git-協作-)
- [Bruno for Backstage](#bruno-for-backstage)
- [重要連結 📌](#重要連結-)
- [展示 🎥](#展示-)
- [分享使用感想 📣](#分享使用感想-)
- [發佈到新的套件管理器](#發佈到新的套件管理器)
- [保持聯繫 🌐](#保持聯繫-)
- [商標](#商標)
- [參與貢獻 👩‍💻🧑‍💻](#參與貢獻-)
- [作者](#作者)
- [授權條款 📄](#授權條款-)

## 安裝

Bruno 提供 Mac、Windows 和 Linux 版本的二進位檔案，可在[我們的網站](https://www.usebruno.com/downloads)下載。

您也可以透過 Homebrew、Chocolatey、Scoop、Snap、Flatpak 和 Apt 等套件管理器來安裝 Bruno。

```sh
# 在 Mac 上透過 Homebrew 安裝
brew install bruno

# 在 Windows 上透過 Chocolatey 安裝
choco install bruno

# 在 Windows 上透過 Scoop 安裝
scoop bucket add extras
scoop install bruno

# 在 Windows 上透過 winget 安裝
winget install Bruno.Bruno

# 在 Linux 上透過 Snap 安裝
snap install bruno

# 在 Linux 上透過 Flatpak 安裝
flatpak install com.usebruno.Bruno

# 在 Arch Linux 上透過 AUR 安裝
yay -S bruno

# 在 Linux 上透過 Apt 安裝
sudo mkdir -p /etc/apt/keyrings
sudo apt update && sudo apt install gpg curl
curl -fsSL "https://keyserver.ubuntu.com/pks/lookup?op=get&search=0x9FA6017ECABE0266" \
  | gpg --dearmor \
  | sudo tee /etc/apt/keyrings/bruno.gpg > /dev/null
sudo chmod 644 /etc/apt/keyrings/bruno.gpg
echo "deb [arch=amd64 signed-by=/etc/apt/keyrings/bruno.gpg] http://debian.usebruno.com/ bruno stable" \
  | sudo tee /etc/apt/sources.list.d/bruno.list
sudo apt update && sudo apt install bruno
```

## Bruno CLI

**Bruno CLI** 讓您能從命令列執行您的 API 集合，非常適合自動化測試與 CI/CD 流水線。請使用您選擇的套件管理器從 npm 安裝：

```sh
npm install -g @usebruno/cli
```

切換到包含您集合的目錄並執行：

```sh
# 執行集合中的每一個請求
bru run

# 執行單一請求
bru run request.yml

# 針對特定環境執行一個資料夾
bru run folder --env Local
```

完整的命令參考，請參閱 [Bruno CLI 說明文件](https://docs.usebruno.com/bru-cli/overview)。

## 使用 Docker 執行

官方的 **Bruno CLI** Docker 映像檔讓您能在 CI/CD 流水線中以及本機執行 API 集合，無需在主機上安裝 Node.js 或 npm。每次 CLI 發佈時，映像檔都會同時發佈到 [Docker Hub](https://hub.docker.com/r/usebruno/cli) 和 [GitHub Container Registry](https://ghcr.io/usebruno/cli)，並提供適用於 `linux/amd64` 與 `linux/arm64` 的 `alpine` 和 `debian` 兩種版本。

```sh
# 從 Docker Hub 拉取
docker pull usebruno/cli:latest

# 或從 GitHub Container Registry 拉取
docker pull ghcr.io/usebruno/cli:latest

# 透過掛載目前目錄來執行一個集合
docker run -v $(pwd):/bruno usebruno/cli run
```

關於版本變體、標籤對照表、環境檔案，以及 CI 範例（GitHub Actions、GitLab CI、Jenkins），請參閱完整的 [Bruno CLI Docker 說明文件](https://docs.usebruno.com/bru-cli/docker)。

## 功能

### 跨多個平台執行 🖥️

![bruno](../../assets/images/run-anywhere.png) <br /><br />

### 透過 Git 協作 👩‍💻🧑‍💻

或任何您選擇的版本控制系統

![bruno](../../assets/images/version-control.png) <br /><br />

## Bruno for Backstage

官方的 [Backstage](https://backstage.io) 外掛程式可將您的 Bruno 集合帶入您的開發者入口網站，並與它們所測試的 API 相連結。您可以搜尋集合、查看擁有者、預覽集合，並一鍵在 Bruno 中開啟。

[線上示範](https://backstage.usebruno.com) · [說明文件](https://docs.usebruno.com/integrations/backstage/overview) · [儲存庫](https://github.com/usebruno/bruno-backstage-plugin)

## 重要連結 📌

- [我們的長期願景](https://github.com/usebruno/bruno/discussions/269)
- [發展藍圖](https://www.usebruno.com/roadmap)
- [說明文件](https://docs.usebruno.com)
- [Stack Overflow](https://stackoverflow.com/questions/tagged/bruno)
- [網站](https://www.usebruno.com)
- [定價](https://www.usebruno.com/pricing)
- [下載](https://www.usebruno.com/downloads)

## 展示 🎥

- [使用感想](https://github.com/usebruno/bruno/discussions/343)
- [知識庫](https://github.com/usebruno/bruno/discussions/386)
- [Scriptmania](https://github.com/usebruno/bruno/discussions/385)

## 分享使用感想 📣

如果 Bruno 在工作上對您和您的團隊有所幫助，請別忘了在我們的 [GitHub 討論區](https://github.com/usebruno/bruno/discussions/343)分享您的使用感想。

## 發佈到新的套件管理器

詳情請見[這裡](../publishing/publishing_zhtw.md)。

## 保持聯繫 🌐

[𝕏 (Twitter)](https://twitter.com/use_bruno) <br />
[網站](https://www.usebruno.com) <br />
[Discord](https://discord.com/invite/KgcZUncpjq) <br />
[LinkedIn](https://www.linkedin.com/company/usebruno)

## 商標

**名稱**

`Bruno` 是 [Anoop M D](https://www.helloanoop.com/) 持有的商標。

**Logo**

Logo 來源為 [OpenMoji](https://openmoji.org/library/emoji-1F436/)。授權條款：CC [BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/)

## 參與貢獻 👩‍💻🧑‍💻

我很高興您有意改善 Bruno。請查看[貢獻指南](../contributing/contributing_zhtw.md)。

即使您無法透過程式碼做出貢獻，也請不要猶豫，歡迎提出錯誤回報，以及為解決您的使用情境而需要實作的功能需求。

## 作者

<div align="center">
    <a href="https://github.com/usebruno/bruno/graphs/contributors">
        <img src="https://contrib.rocks/image?repo=usebruno/bruno" />
    </a>
</div>

## 授權條款 📄

[MIT](../../license.md)
