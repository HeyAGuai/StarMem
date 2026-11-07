export const modules = {
  private: { title: "私有记忆", icon: "Database", local: true, api: "GET /api/local/memories", actions: ["搜索", "类型与状态筛选", "排序", "分页", "添加私有记忆", "详情", "活动", "演进", "文件变化检查", "复核与反馈", "导出交接"] },
  shared: { title: "共享记忆", icon: "Users", api: "GET /api/projects/:id/memories", actions: ["账号项目切换", "项目搜索", "记忆搜索", "类型与状态筛选", "排序", "分页", "详情", "活动", "演进", "复核与反馈", "撤回确认", "导出交接"] },
  queue: { title: "同步队列", icon: "Upload", local: true, auth: true, api: "POST /api/local/process", actions: ["按状态筛选", "开始处理", "处理进度", "单条重试", "结果汇总", "失败详情"] },
  localSettings: { title: "本机设置", icon: "Settings2", local: true, api: "PUT /api/local/config", actions: ["账号连接", "自动模型", "自定义 API", "协议与推理强度", "密码显隐", "保存配置", "用量与缓存明细", "未返回用量", "每日用量"] },
  projects: { title: "项目", icon: "FolderGit2", team: true, api: "GET/POST /api/projects", actions: ["项目列表", "搜索", "新建项目", "进入项目", "空项目引导"] },
  repositories: { title: "仓库", icon: "GitBranch", team: true, api: "GET/POST/DELETE /api/projects/:id/repos", actions: ["关联仓库", "配置代理", "凭证保留与清除", "移除确认", "错误重试"] },
  members: { title: "成员", icon: "Users", team: true, api: "GET/POST /api/projects/:id/members", actions: ["成员列表", "添加已有账号", "项目角色", "移除成员", "团队账号", "创建账号", "停用账号", "启用账号"] },
  conflicts: { title: "冲突复核", icon: "ShieldCheck", team: true, api: "PATCH /api/conflicts/:id", actions: ["冲突列表", "双记忆对照", "查看两侧详情", "标记已解决", "完成反馈"] },
  work: { title: "任务与风险", icon: "ListChecks", team: true, api: "GET/POST /api/projects/:id/work-items; PATCH/DELETE /api/work-items/:id", actions: ["任务与风险切换", "创建", "优先级", "负责人", "日期选择", "详情", "状态修改", "删除确认"] },
  integrations: { title: "集成", icon: "Plug", team: true, api: "GET /api/projects/:id/integrations", actions: ["连接状态", "仓库来源", "提交来源查询", "来源结果", "未配置与失败状态"] },
  devices: { title: "设备密钥", icon: "KeyRound", team: true, api: "GET/POST /api/devices; POST /api/devices/:id/revoke", actions: ["设备列表", "创建设备", "密钥仅一次展示", "显隐", "复制成功与失败", "撤销确认", "已撤销状态"] },
  audit: { title: "审计", icon: "ScrollText", team: true, admin: true, api: "GET /api/projects/:id/audit", actions: ["操作筛选", "搜索", "记录详情", "敏感内容脱敏"] },
  settings: { title: "项目设置", icon: "Settings2", team: true, admin: true, api: "PATCH /api/projects/:id", actions: ["基本信息", "共享规则", "版本号", "保存中", "保存成功", "保存失败保留输入", "未保存离开确认"] },
  guide: { title: "使用指南", icon: "BookOpen", api: "Static guide", actions: ["章节切换", "本地使用", "账号与项目", "共享规则", "用量解释", "返回工作台"] },
} as const;

export const stateCatalog = [
  ["ready", "正常"],
  ["loading", "加载中"],
  ["empty", "空数据"],
  ["error", "请求失败"],
  ["offline", "网络离线"],
  ["forbidden", "无权限"],
  ["expired", "登录过期"],
  ["slow", "长时间等待"],
] as const;

export const motion = {
  hover: 120, panel: 180, drawer: 240, modal: 200, exit: 160,
  spinner: 800, shimmer: 1400, toast: 3200, searchDebounce: 300,
  pendingDelay: 150, slowThreshold: 10000,
};
