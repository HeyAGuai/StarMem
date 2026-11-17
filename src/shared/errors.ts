export class AppError extends Error {
  constructor(public code: string, public status = 400) {
    super(code);
  }
}

const messages: Record<string, [string, string]> = {
  unauthorized: ["请先登录或检查设备密钥", "Sign in or check your device key"],
  forbidden: ["没有此项目的访问权限", "You do not have access to this project"],
  not_found: ["记录不存在或已撤回", "Record not found or retracted"],
  invalid_input: ["输入内容不符合要求", "Invalid input"],
  invalid_credentials: ["邮箱或密码不正确", "Incorrect email or password"],
  invalid_setup_token: ["初始化凭证不正确，请使用部署时生成的凭证", "Incorrect setup token. Use the token generated during deployment."],
  already_initialized: ["团队已经初始化", "The team is already initialized"],
  setup_required: ["请先创建管理员账号", "Create an administrator account first"],
  sensitive_content: ["内容未通过隐私检查", "Content did not pass the privacy check"],
  invalid_policy: ["项目判定规则已更新，请重新判定", "Project policy changed; classify again"],
  historical_memory: ["只能共享加入项目后产生的新记忆", "Only new memories created after joining can be shared"],
  conflict: ["记录已存在或操作冲突", "Record already exists or operation conflicts"],
  rate_limited: ["请求过于频繁，请稍后重试", "Too many requests; try again later"],
  invalid_origin: ["请求来源不受信任", "Untrusted request origin"],
  internal_error: ["服务暂时不可用", "Service temporarily unavailable"],
  retracted: ["该记忆已被撤回或删除", "This memory was retracted or deleted"],
  git_integration_unavailable: ["Git 平台暂时无法访问", "The Git provider is temporarily unavailable"],
  host_model_unavailable: ["未找到宿主软件可独立调用的模型 API。订阅会话不能复用，请在本机设置中配置模型 API", "No independently callable host model API was found. Subscription sessions cannot be reused; configure a model API in local Settings."],
  model_endpoint_not_found: ["模型接口返回 HTTP 404，请检查接口地址、接口类型或模型名称", "The model API returned HTTP 404. Check the base URL, API type or model name."],
  proxy_encryption_not_configured: ["云端尚未配置代理凭证加密密钥，暂时不能保存代理账号密码", "The cloud server has no proxy credential encryption key, so proxy credentials cannot be saved."],
};

export function errorMessage(code: string, language: string) {
  return (messages[code] ?? messages.internal_error)[language.startsWith("en") ? 1 : 0];
}
