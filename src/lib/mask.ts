/** « thomas@exemple.fr » → « t•••@e•••.fr » : l'adresse n'apparaît pas en clair à l'écran. */
export function maskEmail(email: string | null | undefined): string {
  if (!email) return ''
  const [local, domain = ''] = email.split('@')
  const dot = domain.lastIndexOf('.')
  const host = dot > 0 ? domain.slice(0, dot) : domain
  const tld = dot > 0 ? domain.slice(dot) : ''
  return `${local.slice(0, 1)}•••@${host.slice(0, 1)}•••${tld}`
}

/** Attributs qui empêchent navigateurs et gestionnaires de mots de passe de remplir un champ. */
export const NO_FILL = {
  autoComplete: 'off',
  'data-1p-ignore': 'true',
  'data-lpignore': 'true',
  'data-bwignore': 'true',
  'data-form-type': 'other',
} as const
