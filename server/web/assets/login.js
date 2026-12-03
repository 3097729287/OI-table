import { login } from "./api.js";
import { message } from "./views.js";

const form = document.getElementById("login-form");
const status = document.getElementById("login-status");
const input = document.getElementById("login-token");
const button = form.querySelector("button");

form.addEventListener("submit", async event => {
  event.preventDefault();
  const token = input.value.trim();
  if (button.disabled || !token) return;
  button.disabled = true;
  message(status, "正在登录…");
  try {
    await login(token);
  } catch (error) {
    message(status, error.message, "error");
    button.disabled = false;
    input.focus();
    return;
  }
  input.value = "";
  window.location.replace("/");
});
