# 哈妮 Hani · 客語即時聊天機器人

國立聯合大學客家研究學院客家AI生態系的客語通話介面，標題為「想講客話，打分哈妮」。以 hakkaGPT V2 助理為後端，預設 `voice_language: hak`，使用 LiveKit 雙向音訊與 SSE 字幕串流。

包含圓圈音量波紋、通話計時、掛斷、麥克風暫停、助理靜音、語音恢復、可開關的置頂字幕與文字對話。固定招呼為「你好，食飽吂？」，掛斷道別為「承蒙你，正來尞」。招呼若被瀏覽器阻擋自動播放，會在按下開始通話後重試。

## 本機開發

需要 Node.js 22.22 以上。執行 `npm install`，將 `.dev.vars.example` 複製為忽略追蹤的 `.dev.vars`，填入 `HAKKA_API_KEY`。執行 `npm run dev`。麥克風需要 HTTPS 或 localhost；瀏覽器會自行詢問麥克風權限。

## 平台設定

- `HAKKA_API_KEY`：僅設定在後端環境，不可寫入前端、Git 或公開設定檔。現行部署由 Sites 管理。
- 平台主機固定為 `https://hakka-v2-test.ouob.net`，後端僅代理明確列出的助理 API。
- 網站維持公開，不提供登入、歷史列表或記憶對話功能。每次開啟或重新整理頁面都建立新對話，舊的網址對話編號不會被沿用。
- 不儲存錄音。音訊直接送往平台 LiveKit；訊息及歷史紀錄仍由 hakkaGPT V2 保存。目前頁面的語音與文字共用同一段對話，以每頁獨立的短效權杖隔離存取。取消記憶功能不會刪除原平台已保存的資料。
- 文字訊息與原頁相同，僅去除首尾空白後原文送出，不另加提示、不改寫平台回覆用字。語音仍設定為客語，實際翻譯與語音由原平台負責。
- 語音預設客語；腔調採 v2 新對話的預設四縣，亦可在對話中請助理改用海陸。

## 檢查

`node --test tests/*.test.mjs` 驗證串流、API 限制、憑證更新、語音恢復及招呼播放。`npx tsc --noEmit` 檢查型別；`npm run build` 建置 Worker 與前端。

語音測試仍需實體麥克風，請開啟頁面、允許收音，說一句話，確認字幕、客語回覆及音量波紋。

## 部署

目前是 Vinext + Cloudflare Worker 架構，API 入口在 `worker/index.ts`，平台串接在 `lib/hakka-v2.ts`。`.openai/hosting.json` 記錄既有 Sites 部署識別，沒有帳密。

此版本尚未遷移為 Vercel 專案。部署到 Vercel 前，需調整建置方式及 API 路由、環境變數和串流執行時間；公開服務還需加入訪客授權、對話隔離與用量限制。

固定語音的腔調、語者及長度見 [音訊規格](public/audio/README.md)。


## v2 串接

- 介面使用官方 `@aihakkalab/agent-client` 0.1.0；使用 hakkaGPT 原始碼庫提供的套件封裝，來源 commit `78c4c6356d0f39a67a89296b2fe50c11d8f90664`。
- Worker 的 `HAKKA_API_KEY` 為伺服器 secret，呼叫 `https://hakka-v2-test.ouob.net/api/v2/auth/tokens` 換取短效使用者權杖。測試站的管理登入密碼及 TOTP 不需要放在網站。
- 每次載入建立獨立的隨機匿名使用者；更新權杖使用僅在記憶體的簽章憑證，重新整理不會延續歷史，也不共用其他分頁的身份。
- SDK 負責語音打斷、重連、語言確認、文字串流及字幕同步；預設 `hak`，保留開場與掛斷客語音檔。
