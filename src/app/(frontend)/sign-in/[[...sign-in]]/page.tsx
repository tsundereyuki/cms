import { SignIn } from '@clerk/nextjs'

export default function SignInPage() {
  return (
    <SignIn
      fallbackRedirectUrl="/admin"
      path="/sign-in"
      routing="path"
      withSignUp={false}
    />
  )
}
