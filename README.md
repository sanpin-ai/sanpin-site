# 三品 SANPIN MEDIA 一頁式網站

正式網址：https://sanpin-ai.com 、 https://www.sanpin-ai.com

## 資料夾說明
- `sanpin-site/`：網站本體（`index.html` 和 `images/`）
- `wrangler.jsonc`：Cloudflare 設定檔（網站名稱、網址），**不要修改**

## 更新流程
1. 工程師-阿帥在新的分支（branch）修改 `sanpin-site/` 裡的檔案，並開一個 Pull Request
2. Cloudflare 自動產生預覽網址，阿帥把網址傳給 Kevin
3. Kevin 用手機看過預覽，沒問題就按 **Merge**
4. 合併到 `main` 後，Cloudflare 自動更新正式網站（約 1 分鐘）

## 規則
- `main` 分支受保護：只有 Kevin 按 Merge 才能更新正式網站
- 不可修改電話、Email、地址、LINE ID、價格，除非 Kevin 指示
- 不可放 AI 辦公室入口或任何內部網址
- 不可放任何密碼、金鑰
