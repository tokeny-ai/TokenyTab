// TokenyTab Landing Page Configuration
// 只需要改这里，就能一键替换你的商店链接、返佣链接和联系方式！
window.TOKENY_CONFIG = {
  // 1. 商店与源码链接（已接入你的微软 Edge 商店真实链接）
  edgeStoreUrl: "https://microsoftedge.microsoft.com/addons/detail/tokenytab/ongkldekhcipedilejibnbjbeialaclb",
  chromeStoreUrl: "", // Chrome 商店上架后填这里；留空时会引导 GitHub Releases 离线安装
  githubUrl: "https://github.com/tokeny-ai/TokenyTab",
  releasesUrl: "https://github.com/tokeny-ai/TokenyTab/releases/latest",
  demoVideoUrl: "https://github.com/tokeny-ai/TokenyTab/releases/download/v0.6.2/TokenyTab-Demo-1080p.mp4",
  issueRequestUrl: "https://github.com/tokeny-ai/TokenyTab/issues/new?template=site-tool-request.yml",

  // 2. 新手免费/低成本 API Key 引导（降低 BYOK 上手流失）
  // 实测说明：硅基流动「推荐官」每邀 1 位实名新用户双方各得 ¥16 代金券（抵扣算力，不可提现）；
  // Novita AI 有公开 10% 现金 Affiliate 计划；DeepSeek 官方无返佣但性价比最高。
  referrals: [
    {
      name: "硅基流动 SiliconFlow",
      nameEn: "SiliconFlow",
      badge: "实名送 ¥16 额度",
      badgeEn: "¥16 Free Credits",
      desc: "DeepSeek / Qwen / Kimi 国内直连，填邀请码双方各得 16 元券",
      descEn: "Fast CN endpoint for DeepSeek / Qwen / Kimi",
      url: "https://cloud.siliconflow.cn/"
    },
    {
      name: "Novita AI（支持海外多模型）",
      nameEn: "Novita AI",
      badge: "200+ 开源模型",
      badgeEn: "200+ Models",
      desc: "OpenAI 兼容接口，覆盖 DeepSeek / Llama / Qwen，支持官方 Affiliate 现金返佣",
      descEn: "OpenAI-compatible API with 200+ open models",
      url: "https://novita.ai/"
    },
    {
      name: "DeepSeek 官方 API",
      nameEn: "DeepSeek Official",
      badge: "极低单价",
      badgeEn: "Ultra Low Cost",
      desc: "官方直连按量计费，几块钱能用很久",
      descEn: "Official pay-as-you-go reasoning & chat API",
      url: "https://platform.deepseek.com/"
    }
  ],

  // 3. 商业化与联系入口（可换成飞书多维表格/金数据/Tally/微信号/邮箱）
  waitlistUrl: "https://github.com/tokeny-ai/TokenyTab/discussions",
  customContactUrl: "https://github.com/tokeny-ai/TokenyTab/issues/new",
  contactHintZh: "微信 / 邮箱联系可在 config.js 中替换",
  contactHintEn: "Configure your contact / form URL in config.js"
};
