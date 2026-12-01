
import { useState } from "react";
import { supabase } from "./supabase";
import lightLogo from "./margintrix-logo-light.png";
import "./Signup.css";

function Login({ onLoginSuccess, onShowSignup }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  async function handleLogin(event) {
    event.preventDefault();
    setError("");
    setLoading(true);

    try {
      const { data, error: loginError } =
        await supabase.auth.signInWithPassword({
          email: email.trim().toLowerCase(),
          password,
        });

      if (loginError) throw loginError;

      if (!data.user || !data.session) {
        throw new Error("Login was incomplete. Please try again.");
      }

      onLoginSuccess?.({
        user: {
          id: data.user.id,
          fullName:
            data.user.user_metadata?.full_name ||
            data.user.email?.split("@")[0] ||
            "User",
          email: data.user.email,
        },
        token: data.session.access_token,
      });
    } catch (err) {
      setError(
        err.message === "Failed to fetch"
          ? "Cannot connect to Supabase. Check your internet connection and configuration."
          : err.message || "Unable to log in right now."
      );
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
          <p className="signup-eyebrow">WELCOME BACK</p>
          <h1>Log in to your account</h1>
          <p>Continue managing your business finances.</p>
        </div>

        <form onSubmit={handleLogin} className="signup-form">
          <label htmlFor="loginEmail">Email address</label>
          <input
            id="loginEmail"
            type="email"
            placeholder="you@example.com"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            autoComplete="email"
            required
          />

          <label htmlFor="loginPassword">Password</label>
          <input
            id="loginPassword"
            type="password"
            placeholder="Enter your password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            autoComplete="current-password"
            required
          />

          {error && (
            <p className="signup-error" role="alert">
              {error}
            </p>
          )}

          <button type="submit" disabled={loading}>
            {loading ? "Logging in..." : "Log in"}
          </button>
        </form>

        <p className="signup-login">
          Don't have an account?{" "}
          <button
            type="button"
            className="signup-link"
            onClick={onShowSignup}
          >
            Create account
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

export default Login;
