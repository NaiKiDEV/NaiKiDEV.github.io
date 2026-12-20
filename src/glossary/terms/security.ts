import type { Term } from "../types.ts";

const terms: readonly Term[] = [
  {
    id: "authentication",
    term: "Authentication",
    aka: ["authn"],
    text: "Verifying the identity of a user or system by checking a credential it presents, such as a password, a signed token or a certificate. It is separate from [[authorization|authorization]], which decides what the verified caller may do, and HTTP's 401 Unauthorized means missing or failed authentication, despite its name.",
    see: ["password-hashing", "oauth", "jwt"],
  },
  {
    id: "authorization",
    term: "Authorization",
    aka: ["authz", "access control"],
    text: "Deciding whether a caller may perform a given action on a given resource, by rules based on roles, ownership or other attributes. It relies on [[authentication|authentication]] to establish who the caller is, and has to be enforced on the server, because a check in client code can be skipped.",
    see: ["oauth", "cors", "jwt"],
  },
  {
    id: "oauth",
    term: "OAuth",
    aka: ["OAuth 2.0", "OpenID Connect", "OIDC"],
    text: "A standard for delegated [[authorization|authorization]]: an authorization server gives an application an access token to call an API for a user, limited to the scopes the user approved, without the application seeing the user's credentials. OpenID Connect adds [[authentication|authentication]] on top, with an ID token that tells the application who signed in.",
    see: ["jwt"],
  },
  {
    id: "jwt",
    term: "JWT",
    full: "JSON Web Token",
    text: "A token format, defined in RFC 7519, that carries claims in JSON and is usually signed, so a recipient can verify its issuer and that it wasn't altered. Anyone holding a signed token can read its claims, and it stays valid until expiry unless the server keeps state to revoke it.",
    see: ["oauth", "authentication"],
  },
  {
    id: "password-hashing",
    term: "Password hashing",
    aka: ["salt", "key stretching"],
    text: "Storing a password as the output of a deliberately slow one-way function such as Argon2, scrypt or bcrypt, so passwords can be recovered from stolen hashes only by guessing, and each guess is costly. Each hash includes a salt, a random value per password, so identical passwords hash differently and precomputed tables are useless.",
    see: ["authentication"],
  },
  {
    id: "xss",
    term: "Cross-site scripting",
    aka: ["XSS"],
    text: "An attack that runs a script of the attacker's choosing in a site's pages, in other users' browsers, by getting input inserted into the page as markup or code without escaping or sanitising. The script runs with the site's [[same-origin-policy|origin]], so it can read anything the page can and send requests as the user.",
    see: ["content-security-policy", "csrf", "sql-injection"],
  },
  {
    id: "csrf",
    term: "Cross-site request forgery",
    aka: ["CSRF", "XSRF"],
    text: "An attack in which another site makes a signed-in user's browser send a request to the target site, which arrives with the user's cookies and so with their authority. The usual defences are `SameSite` cookies, which the browser leaves off cross-site requests, and form tokens that other sites can't read, so a forged request can't include one.",
    see: ["cors", "same-origin-policy", "xss"],
  },
  {
    id: "sql-injection",
    term: "SQL injection",
    aka: ["SQLi"],
    text: "An attack in which input concatenated into a SQL statement is parsed as part of the SQL, changing what the statement does. Parameterised queries prevent it, because values are passed separately from the statement and never parsed as SQL; table or column names built from input need an allowlist.",
    see: ["xss"],
  },
  {
    id: "same-origin-policy",
    term: "Same-origin policy",
    aka: ["SOP"],
    text: "A browser rule that stops a page's scripts from reading data that belongs to a different origin (scheme, host and port), such as responses, frames and storage. It blocks reading but generally not sending or embedding: forms can still post across origins and pages can embed images and scripts from anywhere.",
    see: ["cors", "csrf", "content-security-policy"],
  },
  {
    id: "content-security-policy",
    term: "Content Security Policy",
    aka: ["CSP"],
    text: "A policy, usually sent in the `Content-Security-Policy` response header, that tells the browser where a page may load scripts, styles and other resources from, and whether inline scripts may run. A strict policy, which allows only scripts with a per-response nonce or known hash, is a second defence against [[xss|cross-site scripting]], because most injected scripts can't run under it.",
    see: ["same-origin-policy", "cors"],
  },
];

export default terms;
