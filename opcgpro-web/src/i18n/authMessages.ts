import type { Locale } from "./LanguageProvider";

const messages = {
  signIn: {"zh-CN": "登录", "en": "Sign in", "ja": "ログイン"},
  register: {"zh-CN": "创建账号", "en": "Create account", "ja": "アカウント作成"},
  accountOrEmail: {"zh-CN": "账号或邮箱", "en": "Account or email", "ja": "アカウントまたはメールアドレス"},
  account: {"zh-CN": "玩家账号", "en": "Player account", "ja": "プレイヤーアカウント"},
  password: {"zh-CN": "密码", "en": "Password", "ja": "パスワード"},
  confirmPassword: {"zh-CN": "确认密码", "en": "Confirm password", "ja": "パスワードの確認"},
  showPassword: {"zh-CN": "显示密码", "en": "Show password", "ja": "パスワードを表示"},
  hidePassword: {"zh-CN": "隐藏密码", "en": "Hide password", "ja": "パスワードを隠す"},
  setUpPassword: {"zh-CN": "设置密码", "en": "Set password", "ja": "パスワードを設定"},
  verifying: {"zh-CN": "正在验证...", "en": "Verifying…", "ja": "確認中…"},
  qq: {"zh-CN": "绑定 QQ 并登录", "en": "Link QQ and sign in", "ja": "QQを連携してログイン"},
  bindQq: {"zh-CN": "绑定 QQ", "en": "Link QQ", "ja": "QQを連携"},
  verifiedAccount: {"zh-CN": "已验证登录账号", "en": "Verified account", "ja": "確認済みアカウント"},
  qqInfo: {"zh-CN": "QQ 必须位于当前群白名单；一经绑定，玩家不能自行修改或解绑。", "en": "Your QQ must be on the group allowlist. Contact an administrator to change it after linking.", "ja": "グループの許可リストにあるQQを使用してください。連携後の変更・解除には管理者への連絡が必要です。"},
  forgot: {"zh-CN": "忘记密码？", "en": "Forgot password?", "ja": "パスワードを忘れた場合"},
  recovery: {"zh-CN": "请联系管理员重置密码。", "en": "Contact an administrator to reset your password.", "ja": "パスワードの再設定は管理者に連絡してください。"},
  back: {"zh-CN": "返回登录", "en": "Back to sign in", "ja": "ログインに戻る"},
  passwordMismatch: {"zh-CN": "两次输入的密码不一致。", "en": "The passwords do not match.", "ja": "入力したパスワードが一致しません。"},
  invalidCredentials: {"zh-CN": "账号或密码错误。", "en": "Incorrect account or password.", "ja": "アカウントまたはパスワードが正しくありません。"},
  unavailableName: {"zh-CN": "该账号名不可用，请换一个账号名。", "en": "Choose another account name.", "ja": "別のアカウント名を選んでください。"},
  exists: {"zh-CN": "该账号已存在，请登录。", "en": "This account already exists. Sign in to continue.", "ja": "このアカウントは登録済みです。ログインしてください。"},
  verifyIdentity: {"zh-CN": "该账号需要先由管理员核实身份并重置密码。", "en": "Contact an administrator to verify your identity and reset your password.", "ja": "本人確認とパスワードの再設定について管理者に連絡してください。"},
  alreadySet: {"zh-CN": "该账号已设置密码，请登录。", "en": "This account already has a password. Sign in to continue.", "ja": "パスワードは設定済みです。ログインしてください。"},
  accountChanging: {"zh-CN": "账号认证资料正在变更，请稍后重试。", "en": "Account credentials are being updated. Try again shortly.", "ja": "認証情報の更新中です。しばらくしてから再試行してください。"},
  loginLimited: {"zh-CN": "登录尝试过于频繁，请稍后再试。", "en": "Too many sign-in attempts. Try again later.", "ja": "ログイン試行が多すぎます。しばらくしてから再試行してください。"},
  databaseBusy: {"zh-CN": "玩家数据库暂时不可用", "en": "The account service is temporarily unavailable.", "ja": "現在アカウントサービスを利用できません。"},
  passwordLength: {"zh-CN": "密码长度需为 8–128 个字符。", "en": "Use 8–128 characters for your password.", "ja": "パスワードは8～128文字で入力してください。"},
} satisfies Record<string, Record<Locale, string>>;

export type AuthMessageKey = keyof typeof messages;

export function authText(key: AuthMessageKey, locale: Locale) {
  return messages[key][locale];
}

/** 未识别的服务端错误保留旧协议附带的可读原因。 */
export function authErrorText(code: string | undefined, language: string, fallback: string) {
  const locale = language === "en" || language === "ja" ? language : "zh-CN";
  return code && Object.hasOwn(messages, code) ? authText(code as AuthMessageKey, locale) : fallback;
}
