# 添心設計 · 佈局規劃工作室

獨立可本機執行的室內佈局規劃工具。不需 LINE LIFF 登入。

**線上版（GitHub Pages）：** https://yangjade.github.io/tanxin-layout-planner/

## 本機啟動

```bash
python -m http.server 8080
```

瀏覽器開啟 `http://127.0.0.1:8080/`。

首次開啟若沒有本機進度，會自動載入示範佈局。也可從「更多 / 檔案」載入示範。元件庫會優先列出添心原本的櫃體、家具與門片。

## 三步驟操作

1. **空間**：一鍵套用客廳／臥室／套房，或畫牆、加門、加窗。加門與加窗會放到目前畫面最近的牆上。
2. **櫃體與家具**：搜尋後點一下放到畫面中央，也可直接拖到畫布。
3. **材質**：一鍵套用木紋、板材與地板。

頂列只保留標題、復原／重做、`2D 平面` / `3D 預覽` / `2D+3D 同步`、報價單，以及「更多 / 檔案」（底圖、比例校正、JSON、圖層、截圖）。

選取物件後可直接旋轉、縮放、靠牆吸附、複製或刪除。滾輪以游標為中心縮放；拖曳空白處或右鍵／中鍵可平移畫布。`Esc` 回到選取，`Delete`／`Backspace` 刪除選取物件。

佈局 JSON 格式與原本 `LP_LayoutPlanner` 相容（`drawnAreas`、`placedCabinets`、`layerVisibility`、比例、報價／圖紙匯出）。

## 測試

```bash
npm install
npm run test:unit
```
