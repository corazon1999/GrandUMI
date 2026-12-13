import type { Locale } from "./LanguageProvider";

const messages = {
  signIn: {"zh-CN": "登录", "en": "Sign in", "ja": "ログイン"},
  register: {"zh-CN": "创建账号", "en": "Create account", "ja": "アカウント作成"},
  email: {"zh-CN": "邮箱", "en": "Email", "ja": "メールアドレス"},
  account: {"zh-CN": "玩家账号", "en": "Player account", "ja": "プレイヤーアカウント"},
  password: {"zh-CN": "密码", "en": "Password", "ja": "パスワード"},
  rememberPassword: {"zh-CN": "浏览器记住密码", "en": "Remember password", "ja": "パスワードを保存"},
  useSavedPassword: {"zh-CN": "使用已存密码", "en": "Use saved password", "ja": "保存済みのパスワード"},
  choosingPassword: {"zh-CN": "正在选择…", "en": "Choosing…", "ja": "選択中…"},
  passwordAutofillHint: {"zh-CN": "轻点密码框，可从键盘选择已存密码。首次登录后，请按浏览器提示保存。", "en": "Tap the password field to choose a saved password from your keyboard. Save it when prompted after your first sign-in.", "ja": "パスワード欄をタップしてキーボードから選択できます。初回ログイン後はブラウザの案内に従って保存してください。"},
  confirmPassword: {"zh-CN": "确认密码", "en": "Confirm password", "ja": "パスワードの確認"},
  showPassword: {"zh-CN": "显示密码", "en": "Show password", "ja": "パスワードを表示"},
  hidePassword: {"zh-CN": "隐藏密码", "en": "Hide password", "ja": "パスワードを隠す"},
  setUpPassword: {"zh-CN": "设置密码", "en": "Set password", "ja": "パスワードを設定"},
  verifying: {"zh-CN": "正在验证...", "en": "Verifying…", "ja": "確認中…"},
  forgot: {"zh-CN": "忘记密码？", "en": "Forgot password?", "ja": "パスワードを忘れた場合"},
  recoverTitle: {"zh-CN": "找回密码", "en": "Recover your account", "ja": "パスワードの再設定"},
  recoveryContact: {"zh-CN": "注册邮箱或绑定的 QQ 号", "en": "Registered email or linked QQ number", "ja": "登録メールアドレスまたは連携済みのQQ番号"},
  recoveryHelp: {"zh-CN": "邮箱注册的玩家请填写注册邮箱。旧账号请填写绑定的 QQ 号，重置链接会发到对应的 QQ 邮箱。", "en": "Enter your registration email. For a legacy account, enter your linked QQ number to receive the link in your QQ mailbox.", "ja": "メールで登録した方は登録アドレスを、旧アカウントの方は連携済みのQQ番号を入力してください。QQのメールボックスにリンクを送ります。"},
  sendReset: {"zh-CN": "发送重置链接", "en": "Send reset link", "ja": "再設定リンクを送信"},
  recoverySent: {"zh-CN": "若资料与账号匹配，重置链接将发到对应邮箱，30 分钟内有效。请同时检查垃圾邮件，无法使用原邮箱时请联系管理员。", "en": "If the contact matches an account, check your inbox and spam folder for a link valid for 30 minutes. Contact an administrator if you cannot access that mailbox.", "ja": "一致するアカウントがある場合、30分有効なリンクを送ります。迷惑メールもご確認ください。受信できない場合は管理者にご連絡ください。"},
  newPassword: {"zh-CN": "新密码", "en": "New password", "ja": "新しいパスワード"},
  resetPassword: {"zh-CN": "设置新密码", "en": "Set new password", "ja": "新しいパスワードを設定"},
  passwordRecovered: {"zh-CN": "密码已更新，请使用新密码登录。", "en": "Your password has been updated. Sign in with your new password.", "ja": "パスワードを更新しました。新しいパスワードでログインしてください。"},
  recoveryExpired: {"zh-CN": "密码重置链接无效或已过期，请重新申请。", "en": "This reset link is invalid or expired. Request another one.", "ja": "リンクが無効か期限切れです。再度申請してください。"},
  retryRecovery: {"zh-CN": "重新申请链接", "en": "Request another link", "ja": "リンクを再申請"},
  recoverBusy: {"zh-CN": "提交中…", "en": "Submitting…", "ja": "送信中…"},
  recoverUnavailable: {"zh-CN": "找回密码服务暂时不可用，请稍后重试或联系管理员。", "en": "Recovery is temporarily unavailable. Try again later or contact an administrator.", "ja": "現在再設定できません。しばらくしてから再試行するか、管理者にご連絡ください。"},
  recoverLimited: {"zh-CN": "请求过于频繁，请稍后重试。", "en": "Too many requests. Try again later.", "ja": "しばらくしてから再度お試しください。"},
  recoverInvalid: {"zh-CN": "请输入有效的注册邮箱或绑定的 QQ 号。", "en": "Enter a valid registration email or linked QQ number.", "ja": "有効な登録アドレスまたは連携済みのQQ番号を入力してください。"},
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
