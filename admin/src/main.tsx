import React from "react";
import ReactDOM from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import { ConfigProvider } from "antd";
import zhCN from "antd/locale/zh_CN";
import "./index.css";
import App from "./App";

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <ConfigProvider
      locale={zhCN}
      theme={{
        token: { colorPrimary: "#eab308", borderRadius: 8 },
        components: { Button: { primaryColor: "#141414" } },
      }}
    >
      <BrowserRouter basename={import.meta.env.VITE_ROUTER_BASE || "/"}>
        <App />
      </BrowserRouter>
    </ConfigProvider>
  </React.StrictMode>
);
