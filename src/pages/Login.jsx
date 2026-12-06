import { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import Navbar from '../components/Navbar';
import Footer from '../components/Footer';
import PageBackground from '../components/PageBackground';
import UrgentHelpNotice from '../components/UrgentHelpNotice';
import { Eye, EyeOff } from "lucide-react";

const Login = () => {
  const [formData, setFormData] = useState({
    identifier: '',
    password: ''
  });

  const [error, setError] = useState('');
  // True when the account exists but cannot sign in yet (pending, rejected, archived).
  const [accountBlocked, setAccountBlocked] = useState(false);
  const [loading, setLoading] = useState(false);
  const location = useLocation();
  const justRegistered = Boolean(location.state?.registered);
  const [showPassword, setShowPassword] = useState(false);

  const { login, sessionEndedNotice } = useAuth();
  const navigate = useNavigate();

  const handleChange = (e) => {
    setFormData({
      ...formData,
      [e.target.name]: e.target.value
    });
    setError('');
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setAccountBlocked(false);
    setLoading(true);

    if (!formData.identifier || !formData.password) {
      setError('Please complete all required fields');
      setLoading(false);
      return;
    }

    const result = await login(formData.identifier, formData.password);

    if (result.success) {
      // The counselor workspace is rendered by the same dashboard route as the
      // student workspace; keeping one canonical URL avoids duplicate history
      // entries and makes refresh/deep-link behavior consistent.
      navigate('/dashboard');
    } else {
      setError(result.message || 'Login failed. Please check your credentials.');
      setAccountBlocked(result.status === 403);
    }

    setLoading(false);
  };

  return (
    <PageBackground>
      <Navbar />

      <main className="flex-grow flex items-center justify-center px-4 py-8 md:py-12">
        <div className="w-full max-w-lg">
          <div className="relative bg-gradient-to-br from-white via-primary-50 to-white rounded-3xl shadow-2xl overflow-hidden">

            <div className="absolute top-0 right-0 w-64 h-64 bg-primary-200 rounded-full -mr-32 -mt-32 opacity-20"></div>
            <div className="absolute bottom-0 left-0 w-48 h-48 bg-primary-300 rounded-full -ml-24 -mb-24 opacity-20"></div>

            <div className="relative p-6 sm:p-8 md:p-10">
              {/* Header */}
              <div className="text-center mb-8">
                <div className="inline-flex items-center justify-center w-16 h-16 bg-gradient-to-br from-primary-600 to-primary-700 rounded-2xl shadow-xl mb-4 transform hover:rotate-12 transition-transform duration-300">
                  <svg className="w-8 h-8 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" />
                  </svg>
                </div>
                <h2 className="text-3xl md:text-4xl font-bold text-primary-700 mb-2">Welcome Back</h2>
                <div className="w-20 h-1 bg-gradient-to-r from-primary-500 to-primary-700 mx-auto mb-3 rounded-full"></div>
                <p className="text-gray-600">Please login to access your account</p>
              </div>

              {justRegistered && !error && (
                <UrgentHelpNotice reason="Your registration was submitted. The Guidance Office will review your account before you can log in." />
              )}

              {sessionEndedNotice && !error && (
                <div role="status" className="mb-6 p-4 bg-amber-50 border-l-4 border-amber-500 rounded-lg text-sm font-medium text-amber-800">
                  {sessionEndedNotice}
                </div>
              )}

              {/* Error */}
              {error && (
                <div className="mb-6 p-4 bg-red-50 border-l-4 border-red-500 rounded-lg flex items-start space-x-3 animate-fade-in">
                  <svg className="w-5 h-5 text-red-500 flex-shrink-0 mt-0.5" fill="currentColor" viewBox="0 0 20 20">
                    <path fillRule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zM8.707 7.293a1 1 0 00-1.414 1.414L8.586 10l-1.293 1.293a1 1 0 101.414 1.414L10 11.414l1.293 1.293a1 1 0 001.414-1.414L11.414 10l1.293-1.293a1 1 0 00-1.414-1.414L10 8.586 8.707 7.293z" clipRule="evenodd" />
                  </svg>
                  <p className="text-sm text-red-700 font-medium">{error}</p>
                </div>
              )}

              {accountBlocked && <UrgentHelpNotice />}

              {/* Login Form */}
              <form onSubmit={handleSubmit} className="space-y-5">

                  {/* Identifier */}
                <div className="group">
                  <label htmlFor="identifier" className="block text-sm font-semibold text-gray-700 mb-2">
                    LRN or Username
                  </label>
                  <div className="relative">
                    <input
                      type="text"
                      id="identifier"
                      name="identifier"
                      value={formData.identifier}
                      onChange={handleChange}
                      className="w-full pl-4 pr-4 py-3 border-2 border-gray-200 rounded-xl bg-white focus:ring-2 focus:ring-primary-500"
                      placeholder="Enter LRN or username"
                      required
                    />
                  </div>
                </div>

                {/* Password */}
                <div className="group">
                  <label htmlFor="password" className="block text-sm font-semibold text-gray-700 mb-2">
                    Password
                  </label>
                  <div className="relative">
                    <input
                      type={showPassword ? "text" : "password"}
                      id="password"
                      name="password"
                      value={formData.password}
                      onChange={handleChange}
                      className="w-full pl-4 pr-12 py-3 border-2 border-gray-200 rounded-xl bg-white focus:ring-2 focus:ring-primary-500"
                      placeholder="Enter your password"
                      required
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword(!showPassword)}
                      className="absolute inset-y-0 right-3 flex items-center text-gray-400 hover:text-primary-600 transition-colors"
                      aria-label={showPassword ? "Hide password" : "Show password"}
                    >
                      {showPassword ? (
                        <EyeOff size={20} strokeWidth={2} />
                      ) : (
                        <Eye size={20} strokeWidth={2} />
                      )}
                    </button>
                  </div>
                </div>
                
                {/* Forgot Password */}
                <div className="flex items-center justify-end">
                  <Link to="/forgot-password" className="text-sm text-primary-600 font-semibold">
                    Forgot Password?
                  </Link>
                </div>

                {/* Submit */}
                <button
                  type="submit"
                  disabled={loading}
                  className="group relative w-full py-3.5 bg-primary-600 text-white font-bold rounded-xl shadow-lg hover:bg-primary-700 transition-all"
                >
                  {loading ? "Logging in..." : "Login"}
                </button>
              </form>

              {/* Divider */}
              <div className="relative my-6 text-center text-sm text-gray-500">
                Don't have an account?
              </div>

              <Link
                to="/register"
                className="block w-full py-3 text-center border-2 border-primary-600 text-primary-600 font-semibold rounded-xl hover:bg-primary-50 transition-all"
              >
                Create an Account
              </Link>

            </div>
          </div>
        </div>
      </main>

      <Footer />
    </PageBackground>
  );
};

export default Login;
