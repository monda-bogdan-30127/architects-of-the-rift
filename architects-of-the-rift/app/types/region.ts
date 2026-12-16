export type Region = {
  id: string
  name: string
  server: string
  teams: number
  logo: string
  /** PLAYTEST_2 C5: logo lat (wordmark) → se afișează mai lat decât înalt, ca să se citească. */
  logoWide?: boolean
}