import { SignOutButton } from '@clerk/nextjs'

export default function UnauthorizedPage() {
  return (
    <section className="w-full rounded-xl border border-zinc-200 bg-white p-8 text-center shadow-sm dark:border-zinc-800 dark:bg-zinc-900">
      <h1 className="text-xl font-semibold">Access denied</h1>
      <p className="mt-3 text-sm text-zinc-600 dark:text-zinc-400">
        You are signed in, but this account is not authorized to use this CMS. If this is your CMS,
        add the account&apos;s Clerk user ID to <code className="font-mono">CLERK_ALLOWED_USER_IDS</code>.
      </p>
      <SignOutButton redirectUrl="/sign-in">
        <button
          className="mt-6 inline-flex w-full items-center justify-center rounded-lg bg-accent px-4 py-2.5 text-sm font-medium text-white hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          type="button"
        >
          Sign out and use another account
        </button>
      </SignOutButton>
    </section>
  )
}
