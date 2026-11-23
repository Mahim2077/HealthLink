export function AccountAccessHelp() {
  const email = process.env.NEXT_PUBLIC_ACCOUNT_SUPPORT_EMAIL?.trim();
  const supportHref = email && /^[^\s@?&#]+@[^\s@?&#]+\.[^\s@?&#]+$/.test(email) ? `mailto:${email}` : null;
  return (
    <details className="text-sm leading-6 text-slate-600">
      <summary className="min-h-8 cursor-pointer font-semibold text-slate-800">Need help accessing your account?</summary>
      <p>Check that you opened the right portal and can access your verified recovery email. If you are still signed in on another device, open Settings → Security to check your recovery email.</p>
      {supportHref ? <p className="mt-2"><a className="font-semibold underline" href={supportHref}>Email HealthLink support</a>. Leave passwords, verification codes, and medical information out of the message.</p> : null}
    </details>
  );
}
