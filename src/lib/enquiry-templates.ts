/**
 * Ready-made messages for sold-out products (client and server safe).
 *
 *  - restockEnquiryMessage: what a customer sends the store on WhatsApp.
 *  - restockReplyTemplates: what the merchant can send back.
 */

export interface RestockEnquiryInput {
  storeName: string;
  productName: string;
  /** e.g. "Size: M, Colour: Black" */
  choice?: string;
  quantity?: number;
  productUrl?: string;
}

export function restockEnquiryMessage(input: RestockEnquiryInput): string {
  const item = input.choice ? `"${input.productName}" (${input.choice})` : `"${input.productName}"`;
  const lines = [
    `Hi ${input.storeName}, I'm interested in ${item}, but it shows as sold out on your store.`,
    "",
    `• Quantity I need: ${Math.max(1, input.quantity || 1)}`,
    "• When will it be back in stock?",
    "• Can I pre-order or reserve one?",
    "• Is there a similar item available now?",
    "",
    "Please let me know. Thank you!",
  ];
  if (input.productUrl) lines.push(input.productUrl);
  return lines.join("\n");
}

export interface RestockReplyTemplate {
  id: "back" | "eta" | "preorder" | "alternative";
  label: string;
  text: string;
}

export function restockReplyTemplates(productName: string, productUrl?: string): RestockReplyTemplate[] {
  const link = productUrl ? `\n${productUrl}` : "";
  return [
    {
      id: "back",
      label: "Back in stock",
      text: `Good news! "${productName}" is back in stock. You can order it here before it sells out again:${link}`,
    },
    {
      id: "eta",
      label: "Restock date",
      text: `Thanks for asking about "${productName}". We're restocking soon, expected by [date]. I'll message you as soon as it's available.`,
    },
    {
      id: "preorder",
      label: "Pre-order",
      text: `Thanks for your interest in "${productName}". You can pre-order now and we'll deliver as soon as new stock arrives (around [date]). Shall I reserve one for you?`,
    },
    {
      id: "alternative",
      label: "Suggest alternative",
      text: `Sorry, "${productName}" is sold out right now. A similar item you might like is [product name / link]. Would you like that instead?`,
    },
  ];
}
