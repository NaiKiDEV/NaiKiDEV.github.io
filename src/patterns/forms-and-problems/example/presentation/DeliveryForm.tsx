import { FIELDS, type Field } from "../shared/delivery";
import { useDeliveryForm } from "./use-delivery-form";

const LABELS: Record<Field, string> = {
  name: "Name",
  email: "Email",
  postcode: "Postcode",
};

export function DeliveryForm() {
  const form = useDeliveryForm();
  if (form.status === "sent") {
    return <p>Thanks, we'll deliver to {form.values.postcode}.</p>;
  }

  return (
    <form
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        void form.submit();
      }}
    >
      {form.message && <p role="alert">{form.message}</p>}
      {FIELDS.map((field) => (
        <label key={field}>
          {LABELS[field]}
          <input
            name={field}
            value={form.values[field]}
            aria-invalid={Boolean(form.errors[field])}
            onChange={(e) => form.change(field, e.target.value)}
          />
          {form.errors[field] && <small>{form.errors[field]}</small>}
        </label>
      ))}
      <button disabled={form.status === "sending"}>Continue</button>
    </form>
  );
}
