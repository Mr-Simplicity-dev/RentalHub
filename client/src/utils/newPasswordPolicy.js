export const passwordPattern = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[!@#$%^&*()_+\-=\[\]{};':"\\|,.<>\/?]).{10,}$/;

export function isPasswordWithinByteLimit(password) {
  return new TextEncoder().encode(password).length <= 72;
}

export const passwordLengthMessage = 'Use a shorter password. The limit is 72 bytes, and some characters use more than one byte.';
