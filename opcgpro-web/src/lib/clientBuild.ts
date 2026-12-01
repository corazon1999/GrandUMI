/** 部署脚本在构建网页端时注入提交号，反馈诊断保留完整值。 */
export const CLIENT_BUILD_COMMIT = process.env.NEXT_PUBLIC_GRANDUMI_COMMIT?.trim() || "unknown";
