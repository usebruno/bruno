[English](../../contributing.md)
| [Українська](./contributing_ua.md)
| [Русский](./contributing_ru.md)
| [Türkçe](./contributing_tr.md)
| [Deutsch](./contributing_de.md)
| [Français](./contributing_fr.md)
| [Português (BR)](./contributing_pt_br.md)
| [한국어](./contributing_kr.md)
| [বাংলা](./contributing_bn.md)
| [Español](./contributing_es.md)
| [Italiano](./contributing_it.md)
| [Română](./contributing_ro.md)
| [Polski](./contributing_pl.md)
| [简体中文](./contributing_cn.md)
| **正體中文**
| [日本語](./contributing_ja.md)
| [हिंदी](./contributing_hi.md)
| [Nederlands](./contributing_nl.md)
| [Slovenčina](./contributing_sk.md)
| [فارسی](./contributing_fa.md)

## 讓我們一起讓 Bruno 變得更好！！

我們很高興您有意改善 Bruno。以下是在您的電腦上執行 Bruno 的指南。

### 技術堆疊

Bruno 使用 React 和 Electron 建置。

我們使用的函式庫：

- CSS - Tailwind
- 程式碼編輯器 - CodeMirror
- 狀態管理 - Redux
- 圖示 - Tabler Icons
- 表單 - Formik
- 結構描述驗證 - Yup
- 請求用戶端 - axios
- 檔案系統監測 - chokidar
- i18n - i18next

> [!IMPORTANT]
> 您需要 [Node v24.x 或最新的 LTS 版本](https://nodejs.org/en/)（確切版本固定在 `.nvmrc` 中）。我們在本專案中使用 npm workspaces。

### 專案結構

所有套件都位於 `packages/` 之下：

| 套件 | 說明 |
| --- | --- |
| `bruno-app` | React 前端（renderer） |
| `bruno-electron` | Electron 桌面應用程式（main process） |
| `bruno-cli` | 用於執行集合的命令列介面 |
| `bruno-common` | 共用工具程式 |
| `bruno-requests` | 請求處理（驗證、網路等） |
| `bruno-converters` | 匯入／匯出轉換器（Postman、Insomnia、OpenAPI 等） |
| `bruno-filestore` | 集合檔案的檔案儲存與解析 |
| `bruno-io` | 將轉換後的集合寫入磁碟 |
| `bruno-sqlite` | SQLite 儲存層 |
| `bruno-lang` | `.bru` 語言解析器 |
| `bruno-toml` | TOML 解析器 |
| `bruno-schema` / `bruno-schema-types` | 結構描述驗證與共用型別 |
| `bruno-js` | Script、test、vars 與 assert 執行環境 |
| `bruno-query` | 具備深度導覽、篩選與對應支援的查詢 |
| `bruno-graphql-docs` | GraphQL 說明文件瀏覽器 |
| `bruno-tests` | CLI 測試所使用的測試集合與伺服器 |

端對端（Playwright）測試位於最上層的 `e2e/` 目錄中。

### UI 元件應該放在哪裡

`packages/bruno-app` 中的 React 元件位於以下兩個位置之一：

| 資料夾 | 放置內容 | 範例 |
| --- | --- | --- |
| `src/ui` | 對 Bruno 一無所知的可重複使用基本元件 | `Button`、`Checkbox`、`Tooltip` |
| `src/components` | 功能，以及任何使用 Bruno 資料或邏輯的元件 | `EnvironmentSelector`、`SingleLineEditor` |

只有在以下所有條件都成立時，才將元件加入 `src/ui`。否則，它屬於 `src/components`。

- 其他應用程式可以原封不動地使用它：它完全沒有提及集合、請求或環境。
- 它透過 props 取得一切，不使用 Redux 或 IPC 呼叫。
- 它不從 `src/components` 匯入任何東西。
- 它在不只一個畫面上都有用。

如果一個元件是混合型的，請將它拆分：把 Bruno 邏輯留在 `src/components` 中，並以 `src/ui` 的元件來建構它。

在建置新元件之前，請先查看 [Storybook](https://storybook.usebruno.com/)，因為它可能已經存在。新的 `src/ui` 元件需要 stories 和單元測試。請參閱 [Storybook README](../../packages/bruno-app/storybook/README.md)。

## 開發

Bruno 是一款桌面應用程式。以下是執行 Bruno 的說明。

> 注意：我們使用 React 作為前端，並使用 rsbuild 作為建置與開發伺服器。

### 本機開發

#### 1. 設定

```bash
# 使用 .nvmrc 中指定的 Node 版本
nvm use

# 安裝相依套件並建置所有套件
npm run setup
```

`npm run setup` 會為您完成以下工作：

- 移除現有的 `node_modules` 目錄
- 安裝相依套件（`npm i --legacy-peer-deps`）與平台專屬的原生模組
- 建置共用套件：`graphql-docs`、`bruno-query`、`bruno-common`、`bruno-converters`、`bruno-requests`、`schema-types`、`bruno-filestore`、`bruno-io` 和 `bruno-sqlite`
- 打包 `bruno-js` 的 JS 沙箱函式庫

#### 2. 執行應用程式

```bash
# 同時執行 Electron 與 React 應用程式
npm run dev

# 或啟用 Electron main process 的 hot-reload
npm run dev:watch
```

您也可以分別執行它們：

```bash
# 執行 React 應用程式（終端機 1）
npm run dev:web

# 執行 Electron 應用程式（終端機 2）
npm run dev:electron
```

#### 重新建置共用套件

`npm run dev` **不會**重新建置共用套件。如果您變更了其中一個套件（例如 `bruno-common`、`bruno-requests`、`bruno-filestore`、`bruno-sqlite`），請重新建置它，讓應用程式載入您的變更：

```bash
npm run build:bruno-common
npm run build:bruno-requests
npm run build:bruno-filestore
npm run build:bruno-io
npm run build:bruno-sqlite

# 或在開發期間執行 watcher
npm run watch:common
npm run watch:requests
npm run watch:converters
```

#### 自訂 Electron 的 `userData` 路徑

如果設定了 `ELECTRON_USER_DATA_PATH` 環境變數，且應用程式以開發模式執行，則 `userData` 路徑將會據此變更。

例如：

```sh
ELECTRON_USER_DATA_PATH=$(realpath ~/Desktop/bruno-test) npm run dev:electron
```

這會在您的桌面上建立一個 `bruno-test` 資料夾，並將它用作 `userData` 路徑。

### 疑難排解

執行 `npm install` 時，您可能會遇到 `Unsupported platform` 錯誤。若要解決此問題，您需要刪除 `node_modules` 和 `package-lock.json`，然後執行 `npm run setup`。這應該會安裝應用程式所需的所有必要套件。

```shell
# 刪除子目錄中的 node_modules
find ./ -type d -name "node_modules" -print0 | while read -d $'\0' dir; do
  rm -rf "$dir"
done

# 刪除子目錄中的 package-lock.json
find . -type f -name "package-lock.json" -delete
```

### 測試

請為您的變更加入測試：

- **單元測試**（Jest）：用於邏輯變更——請將它們放在您正在變更的套件中。
- **端對端測試**（Playwright）：用於應用程式中面向使用者的變更——請參閱 [Playwright 測試指南](../playwright-testing-guide.md)。

#### 單元測試

```bash
# 執行單一套件的測試
npm run test --workspace=packages/bruno-app
npm run test --workspace=packages/bruno-electron
npm run test --workspace=packages/bruno-cli
npm run test --workspace=packages/bruno-common
npm run test --workspace=packages/bruno-requests
npm run test --workspace=packages/bruno-converters
npm run test --workspace=packages/bruno-filestore
npm run test --workspace=packages/bruno-io
npm run test --workspace=packages/bruno-sqlite
npm run test --workspace=packages/bruno-js
npm run test --workspace=packages/bruno-lang
npm run test --workspace=packages/bruno-schema
npm run test --workspace=packages/bruno-query
npm run test --workspace=packages/bruno-toml

# 執行單一測試檔案
npm run test --workspace=packages/bruno-app -- path/to/file.spec.js

# 執行所有 workspaces 的測試
npm test --workspaces --if-present
```

#### 端對端測試

```bash
# 執行 e2e 測試套件
npm run test:e2e

# 執行單一 e2e 測試檔案
npx playwright test e2e/tests/collection/create/create-collection.spec.ts --project=default
```

### Linting

```bash
npm run lint:fix
```

也請遵循我們的[程式碼規範](../../CODING_STANDARDS.md)。

### 提出 Pull Request

- 請保持 PR 精簡，並專注於單一事項
- 請在適用的情況下，加入涵蓋您變更的單元測試及／或 e2e 測試
- 請遵循以下分支命名格式：
  - feature/[feature name]：此分支應包含特定功能的變更
    - 範例：feature/dark-mode
  - bugfix/[bug name]：此分支應僅包含特定 bug 的修復
    - 範例：bugfix/bug-1
