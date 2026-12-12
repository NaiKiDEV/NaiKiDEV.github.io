export type StatusClass = "2xx" | "3xx" | "4xx" | "5xx";
export type Retry = "yes" | "idempotent" | "no";

export interface Status {
  code: number;
  name: string;
  when: string;
  send?: string;
  retry: Retry;
}

export interface Group {
  id: StatusClass;
  title: string;
  statuses: readonly Status[];
}

export interface Question {
  ask: string;
  answer: string;
  codes: readonly number[];
}

export interface Field {
  name: string;
  note: string;
}

export const GROUPS: readonly Group[] = [
  {
    id: "2xx",
    title: "Success",
    statuses: [
      { code: 200, name: "OK", when: "Reads, and updates that return the resource.", retry: "no" },
      { code: 201, name: "Created", when: "A new resource exists.", send: "Location", retry: "no" },
      { code: 202, name: "Accepted", when: "Work is queued. Location points at its status.", send: "Location", retry: "no" },
      { code: 204, name: "No Content", when: "Done, and there is nothing to send back.", retry: "no" },
    ],
  },
  {
    id: "3xx",
    title: "Redirection",
    statuses: [
      { code: 304, name: "Not Modified", when: "The client's copy is still current.", send: "ETag", retry: "no" },
      { code: 308, name: "Permanent Redirect", when: "The endpoint moved. Method and body stay the same.", send: "Location", retry: "no" },
    ],
  },
  {
    id: "4xx",
    title: "Client errors",
    statuses: [
      { code: 400, name: "Bad Request", when: "The body can't be parsed, as with broken JSON or wrong types.", retry: "no" },
      { code: 401, name: "Unauthorized", when: "No credentials, or bad ones.", send: "WWW-Authenticate", retry: "no" },
      { code: 403, name: "Forbidden", when: "The caller is known but isn't allowed to do this.", retry: "no" },
      { code: 404, name: "Not Found", when: "It doesn't exist, or the caller shouldn't learn that it does.", retry: "no" },
      { code: 405, name: "Method Not Allowed", when: "The resource exists but doesn't support this method.", send: "Allow", retry: "no" },
      { code: 409, name: "Conflict", when: "Clashes with the current state, such as a duplicate or an invalid transition.", retry: "no" },
      { code: 412, name: "Precondition Failed", when: "If-Match no longer matches because someone saved first.", retry: "no" },
      { code: 413, name: "Content Too Large", when: "The body is over the limit.", retry: "no" },
      { code: 415, name: "Unsupported Media Type", when: "The server doesn't accept this Content-Type.", retry: "no" },
      { code: 422, name: "Unprocessable Content", when: "The body parses but fails validation.", retry: "no" },
      { code: 429, name: "Too Many Requests", when: "Over the rate limit.", send: "Retry-After", retry: "yes" },
    ],
  },
  {
    id: "5xx",
    title: "Server errors",
    statuses: [
      { code: 500, name: "Internal Server Error", when: "Anything unexpected. Log it with an id and keep the details in the log.", retry: "no" },
      { code: 502, name: "Bad Gateway", when: "An upstream service sent an invalid response.", retry: "idempotent" },
      { code: 503, name: "Service Unavailable", when: "Overloaded, or down on purpose.", send: "Retry-After", retry: "yes" },
      { code: 504, name: "Gateway Timeout", when: "An upstream service didn't answer in time.", retry: "idempotent" },
    ],
  },
];

export const QUESTIONS: readonly Question[] = [
  { ask: "Is the caller authenticated?", answer: "401", codes: [401] },
  { ask: "Is it under the rate limit?", answer: "429", codes: [429] },
  { ask: "Is the caller allowed to do this?", answer: "403, or 404 to hide it", codes: [403, 404] },
  { ask: "Does it exist?", answer: "404", codes: [404] },
  { ask: "Can the body be parsed?", answer: "400, 413 or 415", codes: [400, 413, 415] },
  { ask: "Does it pass validation?", answer: "422", codes: [422] },
  { ask: "Does it fit the current state?", answer: "409, or 412 with If-Match", codes: [409, 412] },
];

export const RETRY_LABEL: Readonly<Record<Retry, string>> = {
  yes: "retry",
  idempotent: "retry if idempotent",
  no: "",
};

export const PROBLEM = {
  type: "https://shop.example/problems/invalid-delivery",
  title: "Some fields need another look",
  status: 422,
  detail: "We don't deliver to this postcode yet.",
  instance: "/deliveries/8f2c",
  errors: [{ pointer: "#/postcode", detail: "Outside the delivery area" }],
} as const;

export const FIELDS: readonly Field[] = [
  { name: "type", note: "A URI that names the kind of problem. Clients branch on this. Defaults to about:blank." },
  { name: "title", note: "Short and the same every time this type happens." },
  { name: "status", note: "The HTTP status, copied in for logs and proxies." },
  { name: "detail", note: "About this occurrence, for a person to read." },
  { name: "instance", note: "A URI for this occurrence." },
  { name: "errors", note: "An extension member. Extra data the client needs sits next to the standard fields." },
];
