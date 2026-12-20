'use client'

import { zodResolver } from '@hookform/resolvers/zod'
import { useEffect } from 'react'
import { Controller, useForm } from 'react-hook-form'
import { toast } from 'sonner'

import { saveGitRemoteAction } from '@/admin/actions/git'
import { gitRemoteFormSchema, type GitRemoteFormValues } from '@/admin/schemas'
import type { GitRemoteSummary } from '@/admin/services/git/remotes'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSet,
} from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Spinner } from '@/components/ui/spinner'
import { Switch } from '@/components/ui/switch'

const INCLUDE_OPTIONS = [
  { name: 'includePosts', label: 'Posts', description: 'Markdown and full JSON, drafts included.' },
  { name: 'includePages', label: 'Pages', description: 'Markdown and full JSON, drafts included.' },
  {
    name: 'includeTaxonomies',
    label: 'Categories, tags and authors',
    description: 'One JSON file each.',
  },
  { name: 'includeSettings', label: 'Settings', description: 'Branding / customization.' },
  {
    name: 'includeMedia',
    label: 'Media files',
    description: 'Original uploads. Can make the repository large.',
  },
] as const

function toValues(remote: GitRemoteSummary | null): GitRemoteFormValues {
  return {
    name: remote?.name ?? '',
    url: remote?.url ?? '',
    branch: remote?.branch ?? 'main',
    username: remote?.username ?? '',
    token: '',
    clearToken: false,
    authorName: remote?.authorName ?? '',
    authorEmail: remote?.authorEmail ?? '',
    includePosts: remote?.includePosts ?? true,
    includePages: remote?.includePages ?? true,
    includeTaxonomies: remote?.includeTaxonomies ?? true,
    includeMedia: remote?.includeMedia ?? false,
    includeSettings: remote?.includeSettings ?? true,
    autoBackup: remote?.autoBackup ?? true,
  }
}

export function GitRemoteDialog({
  open,
  onOpenChange,
  remote,
  onSaved,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** null: add a new remote. */
  remote: GitRemoteSummary | null
  onSaved: (remote: GitRemoteSummary) => void
}) {
  const form = useForm<GitRemoteFormValues>({
    resolver: zodResolver(gitRemoteFormSchema),
    defaultValues: toValues(remote),
  })
  const { register, handleSubmit, control, reset, setError, formState } = form
  const { errors, isSubmitting } = formState

  useEffect(() => {
    if (open) reset(toValues(remote))
  }, [open, remote, reset])

  const submit = handleSubmit(async (values) => {
    const result = await saveGitRemoteAction(remote?.id ?? null, values)
    if (!result.ok) {
      for (const [path, message] of Object.entries(result.fieldErrors ?? {})) {
        setError(path as keyof GitRemoteFormValues, { type: 'server', message })
      }
      if (!result.fieldErrors) toast.error(result.error)
      return
    }
    toast.success(remote ? 'Remote updated' : 'Remote added')
    onSaved(result.data)
    onOpenChange(false)
  })

  const text = (
    name: 'name' | 'url' | 'branch' | 'username' | 'authorName' | 'authorEmail',
    label: string,
    props: React.ComponentProps<typeof Input> = {},
  ) => (
    <Field data-invalid={Boolean(errors[name]) || undefined}>
      <FieldLabel htmlFor={`git-${name}`}>{label}</FieldLabel>
      <Input
        id={`git-${name}`}
        aria-invalid={Boolean(errors[name]) || undefined}
        {...props}
        {...register(name)}
      />
      <FieldError errors={[errors[name]]} />
    </Field>
  )

  return (
    <Dialog open={open} onOpenChange={(next) => !isSubmitting && onOpenChange(next)}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{remote ? `Edit ${remote.name}` : 'Add git remote'}</DialogTitle>
          <DialogDescription>An HTTPS repository to back content up to.</DialogDescription>
        </DialogHeader>
        <form id="git-remote-form" onSubmit={submit} className="flex flex-col gap-6">
          <FieldGroup>
            {text('name', 'Name', { placeholder: 'GitHub backup' })}
            {text('url', 'Repository URL', {
              placeholder: 'https://github.com/you/cms-backup.git',
              inputMode: 'url',
            })}
            {text('branch', 'Branch')}
          </FieldGroup>

          <Controller
            control={control}
            name="autoBackup"
            render={({ field }) => (
              <Field orientation="horizontal">
                <FieldContent>
                  <FieldLabel htmlFor="git-autoBackup">Automatic backup</FieldLabel>
                  <FieldDescription>
                    Push after anything is created, changed, published or deleted (once edits pause
                    for 30 seconds).
                  </FieldDescription>
                </FieldContent>
                <Switch
                  id="git-autoBackup"
                  checked={Boolean(field.value)}
                  onCheckedChange={field.onChange}
                />
              </Field>
            )}
          />

          <FieldSet>
            <FieldLegend>Credentials</FieldLegend>
            <FieldGroup>
              {text('username', 'Username', {
                placeholder: 'Optional for most hosts',
                autoComplete: 'off',
              })}
              <Field data-invalid={Boolean(errors.token) || undefined}>
                <FieldLabel htmlFor="git-token">Access token</FieldLabel>
                <Input
                  id="git-token"
                  type="password"
                  autoComplete="new-password"
                  placeholder={
                    remote?.hasToken
                      ? '•••••••• (saved, leave empty to keep)'
                      : 'Personal access token'
                  }
                  {...register('token')}
                />
                <FieldDescription>
                  Needs write access to the repository. Stored encrypted and never shown again.
                </FieldDescription>
                <FieldError errors={[errors.token]} />
              </Field>
              {remote?.hasToken && (
                <Controller
                  control={control}
                  name="clearToken"
                  render={({ field }) => (
                    <Field orientation="horizontal">
                      <Switch
                        id="git-clear-token"
                        checked={field.value}
                        onCheckedChange={field.onChange}
                      />
                      <FieldLabel htmlFor="git-clear-token">Remove saved token</FieldLabel>
                    </Field>
                  )}
                />
              )}
            </FieldGroup>
          </FieldSet>

          <FieldSet>
            <FieldLegend>Commit author</FieldLegend>
            <FieldGroup className="sm:flex-row">
              {text('authorName', 'Name', { placeholder: 'Defaults to your name' })}
              {text('authorEmail', 'Email', {
                placeholder: 'Defaults to your email',
                type: 'email',
              })}
            </FieldGroup>
          </FieldSet>

          <FieldSet>
            <FieldLegend>Include</FieldLegend>
            <FieldGroup>
              {INCLUDE_OPTIONS.map((option) => (
                <Controller
                  key={option.name}
                  control={control}
                  name={option.name}
                  render={({ field }) => (
                    <Field orientation="horizontal">
                      <FieldContent>
                        <FieldLabel htmlFor={`git-${option.name}`}>{option.label}</FieldLabel>
                        <FieldDescription>{option.description}</FieldDescription>
                      </FieldContent>
                      <Switch
                        id={`git-${option.name}`}
                        checked={Boolean(field.value)}
                        onCheckedChange={field.onChange}
                      />
                    </Field>
                  )}
                />
              ))}
            </FieldGroup>
          </FieldSet>
        </form>
        <DialogFooter>
          <Button variant="outline" disabled={isSubmitting} onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button type="submit" form="git-remote-form" disabled={isSubmitting}>
            {isSubmitting && <Spinner />}
            {remote ? 'Save' : 'Add remote'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
