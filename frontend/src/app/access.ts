export function guardRedirect(authenticated: boolean, eligible: boolean, needsGame = false) {
  if (!authenticated) return '/login'
  if (needsGame && !eligible) return '/'
}
