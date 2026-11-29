import { redirect } from "next/navigation";

/** Common misspelling: /forget-password -> /forgot-password */
export default function ForgetPasswordRedirect() {
  redirect("/forgot-password");
}
