
import { useState } from "react";
import { supabase } from "./supabase";
import lightLogo from "./margintrix-logo-light.png";
import "./Signup.css";

function Signup({ onSignupSuccess, onShowLogin }) {
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  async function handleSignup(event) {
    event.preventDefault();
    setError("");
    setSuccess("");

    const name = fullName.trim();
    const normalizedEmail = email.trim().toLowerCase();

    if (name.length < 2 || name.length > 100) {
      setError("Your name must be between 2 and 100 characters.");
      return;
    }

    if (password !== confirmPassword) {
      setError("Your passwords do not match.");
      return;
    }

    if (password.length < 8 || password.length > 72) {
      setError("Your password must contain between 8 and 72 characters.");
      return;
    }

    setLoading(true);

    try {
      const { data, error: signupError } =
        await supabase.auth.signUp({
          email: normalizedEmail,
          password,
          options: {
            data: {
              full_name: name,
            },
          },
        });

      if (signupError) throw signupError;

      if (!data.user) {
        throw new Error(
          "Account creation did not complete. Please try again."
        );
      }

      setFullName("");
      setEmail("");
      setPassword("");
      setConfirmPassword("");

      if (data.session) {
        setSuccess("Your account has been created successfully!");

        onSignupSuccess?.({
          id: data.user.id,
          fullName: name,
          email: data.user.email,
        });
      } else {
        setSuccess(
          "Account created! Check your email to confirm your account, then log in."
        );
      }
    } catch (err) {
      setError(err.message || "Unable to create your account right now.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="signup-page">
      <section className="signup-card">
        <div className="signup-brand">
          <span className="mm-brand mm-brand-light">
            <img className="mm-brand-symbol" src={lightLogo} alt="" draggable="false" />
            <span className="mm-brand-copy">
              <span className="mm-brand-name">Margin<span>Trix</span></span>
              <span className="mm-brand-tagline">BUSINESS INTELLIGENCE</span>
            </span>
          </span>
        </div>

        <div className="signup-heading">
          <p className="signup-eyebrow">YOUR BUSINESS. YOUR NUMBERS.</p>
          <h1>Create your account</h1>
          <p>
            Start understanding your business finances with confidence.
          </p>
        </div>

        <form onSubmit={handleSignup} className="signup-form">
          <label htmlFor="fullName">Full name</label>
          <input
            id="fullName"
            type="text"
            placeholder="Enter your full name"
            value={fullName}
            onChange={(event) => setFullName(event.target.value)}
            autoComplete="name"
            maxLength={100}
            required
          />

          <label htmlFor="signupEmail">Email address</label>
          <input
            id="signupEmail"
            type="email"
            placeholder="you@example.com"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            autoComplete="email"
            required
          />

          <label htmlFor="signupPassword">Password</label>
          <input
            id="signupPassword"
            type="password"
            placeholder="At least 8 characters"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            autoComplete="new-password"
            minLength={8}
            maxLength={72}
            required
          />

          <label htmlFor="confirmPassword">Confirm password</label>
          <input
            id="confirmPassword"
            type="password"
            placeholder="Enter your password again"
            value={confirmPassword}
            onChange={(event) => setConfirmPassword(event.target.value)}
            autoComplete="new-password"
            maxLength={72}
            required
          />

          {error && (
            <p className="signup-error" role="alert">{error}</p>
          )}

          {success && (
            <p className="signup-success" role="status">{success}</p>
          )}

          <button type="submit" disabled={loading}>
            {loading ? "Creating account..." : "Create account"}
          </button>
        </form>

        <p className="signup-login">
          Already have an account?{" "}
          <button
            type="button"
            className="signup-link"
            onClick={onShowLogin}
          >
            Log in
          </button>
        </p>

        <footer className="signup-footer">
          <strong>Financial clarity for confident business decisions</strong>
          <span>Your business records remain private to your account.</span>
        </footer>
      </section>
    </main>
  );
}

export default Signup;
