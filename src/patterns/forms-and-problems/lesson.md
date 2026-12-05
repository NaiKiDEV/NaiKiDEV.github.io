---
title: "Forms and problem details"
summary: "Validating a form in the browser and on the server, and getting the server's answers back onto the right fields."
area: "frontend"
topics: [errors, http]
order: 2
intro: "Forms end up with two sets of errors: the ones the browser can catch and the ones only the server knows about. This is the setup I use to keep them in one place, with problem details (RFC 9457) as the format between the two. The example is the delivery step of the same shop, with a server that only delivers to some postcodes."
windows: [preview, editor, calls, wire]
introFocus: [preview, editor]
columns: ["Form", "Shared rules", "Services", "Server"]
parts: []
files:
  - shared/delivery.ts
  - shared/problem.ts
  - server/delivery.ts
  - server/respond.ts
  - services/delivery-api.ts
  - services/problems.ts
  - presentation/DeliveryForm.tsx
  - presentation/use-delivery-form.ts
steps:
  - title: "Two kinds of no"
    body: |
      A form can be turned down for two kinds of reasons. Some the browser can check on its own: a field is empty, an email has no @. Others only the server knows, like whether it delivers to a postcode, or whether a service it depends on is up.

      I want both kinds to end up in the same place, next to the field they're about.
    detail: |
      The form itself is plain: three inputs, a message slot at the top, a button. Everything interesting happens around it.
    focus: [preview, editor]
    file: "presentation/DeliveryForm.tsx"
    lines: [[24, 36]]
  - title: "Rules both sides can run"
    body: |
      The field rules live in `shared/`, in a plain `validate` that returns an error per field. The form runs it before sending anything, so an empty name never costs a request.
    detail: |
      The server runs the same function again. It can't trust what the browser sends, and sharing the code means the two can't drift apart. That only works because both sides are TypeScript. With a different backend I'd copy the rules and keep the server as the one that decides.
    focus: [editor, preview]
    file: "shared/delivery.ts"
    lines: [[22, 36]]
    play: submit-empty
  - title: "Answering with a problem"
    body: |
      When the server turns a request down, it answers with problem details: a JSON body with `type`, `title` and `status`, sent as `application/problem+json`. For a form I add an `errors` list, one entry per field, each with a JSON pointer like `/postcode`.
    detail: |
      The `type` is a URI that names the kind of problem. I treat it as an identifier the client can rely on, so it doesn't change once it's out. `title` is only text for people.
    focus: [wire, editor]
    file: "shared/problem.ts"
    lines: [[1, 19]]
    play: submit-outside
  - title: "Errors only the server knows"
    body: |
      Whether the shop delivers to a postcode depends on the server's list of areas, so that check can only happen there. If `area.covers` says no, the handler adds an error for `/postcode`, in the same shape as the field rules' errors.
    detail: |
      From the form's side, a missing name and a postcode outside the area look the same: a message under a field. The only difference is where it was found.
    focus: [editor, calls]
    file: "server/delivery.ts"
    lines: [[29, 56]]
    play: submit-outside
  - title: "Reading problems in the service"
    body: |
      `submitDelivery` checks the response's content type. A problem becomes a `Submitted` value with field errors and an optional message. Any other failure throws.
    detail: |
      `fieldErrors` turns each pointer back into a field name and drops pointers it doesn't know. The form never sees a raw response or a JSON pointer, only the same `FieldErrors` shape the client-side rules produce.
    focus: [editor, wire]
    file: "services/problems.ts"
    lines: [[9, 20]]
    play: submit-outside
  - title: "One set of errors"
    body: |
      The hook keeps client errors and server errors apart and merges them for display. Editing a field drops the server's error for that field, because the server hasn't seen the new value yet.
    detail: |
      Client errors only show after the first submit. Telling someone "Enter your name." before they've typed anything feels like being told off, so I wait until they try.
    focus: [preview, editor]
    file: "presentation/use-delivery-form.ts"
    lines: [[21, 27]]
    play: fix-and-resend
  - title: "Problems without a field"
    body: |
      Some problems have no field to point at. When the postcode service is down, the server answers 503 with a `title` and `detail` and no `errors`. `summary` turns that into one message, which the form shows above the fields while keeping everything that was typed.
    detail: |
      A response that isn't problem details at all, like a proxy's HTML error page, throws in the service and ends up as a generic message. That's the one case where I don't try to be specific.
    focus: [preview, wire]
    file: "services/problems.ts"
    lines: [[22, 27]]
    play: area-down
  - title: "Sending once"
    body: |
      While the request is out, the button is disabled, so a double click doesn't send the form twice. On success the hook switches to `sent` and the form is replaced by a confirmation.
    detail: |
      For anything that charges money I'd also send an idempotency key, so a retry after a timeout can't create a second order. Delivery details don't need one.
    focus: [preview, calls]
    file: "presentation/use-delivery-form.ts"
    lines: [[29, 43]]
    play: submit-ok
  - title: "Where I'd stop"
    body: |
      For a form this size I skip form libraries: one rules function, one hook, one service. Once a form has dozens of fields, or steps that depend on each other, a library's per-field state starts to earn its place.
    detail: |
      The part I'd keep either way is the contract: problem details from the server, pointers to fields, and one place on the client that turns them into errors. That holds whatever ends up rendering the inputs.
    focus: [editor, calls]
---
