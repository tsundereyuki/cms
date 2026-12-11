import React from 'react'

type Props = {
  searchParams?: Record<string, string | string[] | undefined>
}

/**
 * Rendered on Payload's /admin/login view. Password login is disabled
 * (`disableLocalStrategy`), so the only way in is through Clerk. In practice
 * the proxy redirects unauthenticated visitors to /sign-in before they get here;
 * this is the fallback if Payload itself redirects to its login route.
 */
export function BeforeLogin({ searchParams }: Props) {
  const raw = searchParams?.redirect
  const requested = typeof raw === 'string' ? raw : '/admin'
  // Only same-site relative paths are allowed as a post-login destination.
  const redirect = requested.startsWith('/') && !requested.startsWith('//') ? requested : '/admin'
  const href = `/sign-in?redirect_url=${encodeURIComponent(redirect)}`

  return (
    <div className="cms-login">
      <p className="cms-login__lead">Sign in with your authorized account to manage content.</p>
      <a className="btn btn--style-primary btn--size-large cms-login__button" href={href}>
        Continue to sign in
      </a>
      <p className="cms-login__note">Access is restricted to allowlisted accounts.</p>
    </div>
  )
}
