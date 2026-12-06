import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import Navbar from '../components/Navbar';
import Footer from '../components/Footer';
import PageBackground from '../components/PageBackground';
import { Eye, EyeOff } from "lucide-react";

const MAX_PROOF_SIZE = 10 * 1024 * 1024;
const ALLOWED_PROOF_TYPES = ['image/jpeg', 'image/png', 'application/pdf'];
const NAME_PATTERN = /^(?=.{1,100}$)\p{L}+(?:['’-]\p{L}+)*(?:\.(?=\s|$))?(?: \p{L}+(?:['’-]\p{L}+)*(?:\.(?=\s|$))?)*$/u;
const GMAIL_PATTERN = /^(?=.{1,64}@)(?![^@]*\.\.)[a-z0-9](?:[a-z0-9.]{0,62}[a-z0-9])?(?:\+[a-z0-9._-]+)?@gmail\.com$/i;
const SECTION_PATTERN = /^(?=.{1,50}$)\p{L}+(?:[ .'-]\p{L}+)*$/u;

const formatProperName = (value) => value
  .trim()
  .replace(/\s+/g, ' ')
  .toLocaleLowerCase()
  .replace(/(^|[\s'’-])(\p{L})/gu, (_, separator, letter) => `${separator}${letter.toLocaleUpperCase()}`);

const validateField = (name, value, values) => {
  const text = typeof value === 'string' ? value.trim() : value;
  switch (name) {
    case 'firstName':
    case 'lastName':
      if (!text) return 'This name is required.';
      return NAME_PATTERN.test(formatProperName(text)) ? '' : 'Use letters, spaces, hyphens, periods, or apostrophes only.';
    case 'studentEmail':
      if (!text) return 'Student email is required.';
      return GMAIL_PATTERN.test(text) ? '' : 'Enter a valid Gmail address ending in @gmail.com.';
    case 'gradeLevel':
      return /^(7|8|9|10)$/.test(text) ? '' : 'Select a grade level.';
    case 'section':
      if (!text) return 'Section is required.';
      return SECTION_PATTERN.test(formatProperName(text)) ? '' : 'Enter a valid section name using letters and name punctuation.';
    case 'lrn':
      if (!text) return 'LRN is required.';
      return /^109323\d{6}$/.test(text) ? '' : 'Enter exactly 12 digits beginning with 109323.';
    case 'parentName':
      if (!text) return 'Parent/guardian name is required.';
      return NAME_PATTERN.test(formatProperName(text)) ? '' : 'Use letters, spaces, hyphens, periods, or apostrophes only.';
    case 'parentEmail':
      if (!text) return 'Parent/guardian email is required.';
      return GMAIL_PATTERN.test(text) ? '' : 'Enter a valid Gmail address';
    case 'parentContact':
      if (!text) return 'Parent contact is required.';
      return /^09\d{9}$/.test(text) ? '' : 'Enter exactly 11 digits beginning with 09.';
    case 'username':
      return text ? '' : 'Username is required.';
    case 'password':
      if (!value) return 'Password is required.';
      return value.length >= 8 ? '' : `Add ${8 - value.length} more character${8 - value.length === 1 ? '' : 's'}.`;
    case 'confirmPassword':
      if (!value) return 'Please confirm your password.';
      return value === values.password ? '' : 'Passwords do not match.';
    default:
      return '';
  }
};

const inputClass = (hasError, extra = '') =>
  `w-full px-4 py-3 border-2 rounded-xl outline-none transition-colors ${hasError
    ? 'border-red-500 bg-red-50 focus:border-red-600'
    : 'border-gray-200 focus:border-primary-500'} ${extra}`;

const FieldMessage = ({ error, note, success = false }) => (
  <p className={`mt-1 text-xs ${error ? 'font-medium text-red-600' : success ? 'font-medium text-green-600' : 'text-gray-500'}`} role={error ? 'alert' : undefined}>
    {error || note}
  </p>
);

const RegistrationNotice = () => (
  <div className="rounded-2xl border border-yellow-200 bg-yellow-50 px-4 py-3 sm:px-5 sm:py-4 text-sm leading-6 text-yellow-900">
    <p className="font-bold">Important Notice</p>
    <p className="mt-1">
      Please provide complete, accurate, and truthful information during registration. Submitted details will be used for account verification and school-related purposes. All personal information will be handled confidentially in accordance with the Data Privacy Act of 2012 (RA 10173).
    </p>
  </div>
);

const Register = () => {
  const [formData, setFormData] = useState({
    role: 'student',

    // Student fields:
    firstName: '',
    lastName: '',
    lrn: '',
    studentEmail: '',
    gradeLevel: '',
    section: '',
    parentName: '',
    parentEmail: '',
    parentContact: '',
    schoolIdProof: null,

    // Shared fields:
    username: '',
    password: '',
    confirmPassword: '',

    // Guidance counselor fields:
    guidanceEmail: '',
    guidanceId: '',
  });

  const [error, setError] = useState('');
  const [fieldErrors, setFieldErrors] = useState({});
  const [loading, setLoading] = useState(false);
  const [showRegistrationForm, setShowRegistrationForm] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const { register } = useAuth();
  const { showToast } = useToast();
  const navigate = useNavigate();

  // Handle input change
  const handleChange = (e) => {
    const { name, value } = e.target;
    const nextValue = name === 'parentContact'
      ? value.replace(/\D/g, '').slice(0, 11)
      : name === 'lrn'
      ? value.replace(/\D/g, '').slice(0, 12)
      : value;
    const nextFormData = { ...formData, [name]: nextValue };
    setFormData(nextFormData);
    setFieldErrors((current) => {
      if (!current[name] && !(name === 'password' && current.confirmPassword)) return current;
      return {
        ...current,
        [name]: validateField(name, nextValue, nextFormData),
        ...(name === 'password' && current.confirmPassword
          ? { confirmPassword: validateField('confirmPassword', nextFormData.confirmPassword, nextFormData) }
          : {}),
      };
    });
    setError('');
  };

  const handleNameBlur = (e) => {
    const { name, value } = e.target;
    const nextValue = ['firstName', 'lastName', 'parentName', 'section'].includes(name)
      ? formatProperName(value)
      : value;
    const nextFormData = { ...formData, [name]: nextValue };
    setFormData(nextFormData);
    setFieldErrors((current) => ({
      ...current,
      [name]: validateField(name, nextValue, nextFormData),
    }));
  };

  // Handle file select
  const handleFileChange = (e) => {
    const file = e.target.files?.[0] || null;

    if (file && !ALLOWED_PROOF_TYPES.includes(file.type)) {
      e.target.value = '';
      setFormData({ ...formData, schoolIdProof: null });
      setFieldErrors((current) => ({ ...current, schoolIdProof: 'Choose a JPG, JPEG, PNG, or PDF file.' }));
      setError('School ID must be a JPG, JPEG, PNG, or PDF file.');
      return;
    }

    if (file && file.size > MAX_PROOF_SIZE) {
      e.target.value = '';
      setFormData({ ...formData, schoolIdProof: null });
      setFieldErrors((current) => ({ ...current, schoolIdProof: 'The selected file is larger than 10 MB.' }));
      setError('School ID file must not exceed 10 MB.');
      return;
    }
    setFormData({ ...formData, schoolIdProof: file });
    setFieldErrors((current) => ({ ...current, schoolIdProof: file ? '' : 'School ID is required.' }));
    setError('');
  };

  // Handle submit
  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setLoading(true);

    const fieldsToValidate = [
      'firstName', 'lastName', 'studentEmail', 'gradeLevel', 'section', 'lrn',
      'parentName', 'parentEmail', 'parentContact', 'username', 'password', 'confirmPassword',
    ];
    const nextFieldErrors = Object.fromEntries(
      fieldsToValidate
        .map((name) => [name, validateField(name, formData[name], formData)])
        .filter(([, message]) => message)
    );
    if (!formData.schoolIdProof) nextFieldErrors.schoolIdProof = 'School ID is required.';
    setFieldErrors(nextFieldErrors);

    if (Object.keys(nextFieldErrors).length) {
      setError('Please correct the highlighted fields before continuing.');
      setLoading(false);
      return;
    }

    if (!formData.username || !formData.password) {
      setError('Please fill in all required fields');
      setLoading(false);
      return;
    }

    if (formData.password !== formData.confirmPassword) {
      setError('Passwords do not match');
      setLoading(false);
      return;
    }

    if (formData.password.length < 8) {
      setError('Password must be at least 8 characters');
      setLoading(false);
      return;
    }

    if (!formData.firstName || !formData.lastName || !formData.lrn || !formData.studentEmail) {
      setError('Please fill all student required fields');
      setLoading(false);
      return;
    }

    if (!formData.parentName || !formData.parentEmail || !formData.parentContact) {
      setError('Please fill all parent/guardian required fields');
      setLoading(false);
      return;
    }

    const firstName = formatProperName(formData.firstName);
    const lastName = formatProperName(formData.lastName);
    const parentName = formatProperName(formData.parentName);

    if (!NAME_PATTERN.test(firstName) || !NAME_PATTERN.test(lastName)) {
      setError("Names may contain letters, spaces, hyphens, periods, and apostrophes only.");
      setLoading(false);
      return;
    }

    if (!NAME_PATTERN.test(parentName)) {
      setError("Parent/guardian name may contain letters, spaces, hyphens, periods, and apostrophes only.");
      setLoading(false);
      return;
    }

    if (!GMAIL_PATTERN.test(formData.studentEmail.trim())) {
      setError('Student email must be a valid @gmail.com address.');
      setLoading(false);
      return;
    }

    if (!GMAIL_PATTERN.test(formData.parentEmail.trim())) {
      setError('Parent/guardian email must be a valid @gmail.com address.');
      setLoading(false);
      return;
    }

    const section = formatProperName(formData.section);
    if (!/^(7|8|9|10)$/.test(formData.gradeLevel) || !SECTION_PATTERN.test(section)) {
      setError('Select Grade 7–10 and enter a valid section name.');
      setLoading(false);
      return;
    }

    const lrnPattern = /^109323\d{6}$/;
    if (!lrnPattern.test(formData.lrn.trim())) {
      setError('LRN must be 12 digits and start with 109323');
      setLoading(false);
      return;
    }

    const parentContactPattern = /^09\d{9}$/;
    if (!parentContactPattern.test(formData.parentContact.trim())) {
      setError('Parent contact must be 11 digits and start with 09.');
      setLoading(false);
      return;
    }

    if (!formData.schoolIdProof) {
      setError('Please upload proof of enrollment (School ID).');
      setLoading(false);
      return;
    }

    if (!ALLOWED_PROOF_TYPES.includes(formData.schoolIdProof.type) || formData.schoolIdProof.size > MAX_PROOF_SIZE) {
      setError('School ID must be a JPG, JPEG, PNG, or PDF file no larger than 10 MB.');
      setLoading(false);
      return;
    }

    const formPayload = new FormData();
    formPayload.append('role', 'student');
    formPayload.append('firstName', firstName);
    formPayload.append('lastName', lastName);
    formPayload.append('username', formData.username.trim());
    formPayload.append('password', formData.password);
    formPayload.append('lrn', formData.lrn.trim());
    formPayload.append('studentEmail', formData.studentEmail.trim().toLowerCase());
    formPayload.append('parentName', parentName);
    formPayload.append('parentEmail', formData.parentEmail.trim().toLowerCase());
    formPayload.append('parentContact', formData.parentContact.trim());
    formPayload.append('gradeLevel', `Grade ${formData.gradeLevel} - ${section}`);
    formPayload.append('schoolIdProof', formData.schoolIdProof);

    const result = await register(formPayload);

    if (result.success) {
      showToast(result.message || 'Registration submitted and pending approval.', 'success');
      navigate('/login', { state: { registered: true } });
    } else {
      setError(result.message || 'Registration failed');
    }

    setLoading(false);
  };

  return (
    <PageBackground>
      <Navbar />

      <main className="flex-grow flex items-center justify-center px-3 py-6 sm:px-4 md:py-12">
        <div className="w-full max-w-4xl">

          <div className="relative bg-gradient-to-br from-white via-primary-50 to-white rounded-3xl shadow-2xl overflow-hidden">

            <div className="relative p-4 sm:p-6 md:p-10">

              {/* Header */}
              <div className="text-center mb-8">
                <div className="inline-flex items-center justify-center w-16 h-16 bg-gradient-to-br from-primary-600 to-primary-700 rounded-2xl shadow-xl mb-4">
                  <svg className="w-8 h-8 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M18 9v3m0 0v3m0-3h3m-3 0h-3m-2-5a4 4 0 11-8 0 4 4 0 018 0zM3 20a6 6 0 0112 0v1H3v-1z" />
                  </svg>
                </div>
                <h2 className="text-3xl md:text-4xl font-bold text-primary-700 mb-2">
                  Create an Account
                </h2>
                <p className="text-gray-600">Join us today! It's quick and easy.</p>
              </div>

              <div className="mb-6">
                <RegistrationNotice />
              </div>

              {!showRegistrationForm && (
                <div className="space-y-4">
                  <button
                    type="button"
                    onClick={() => setShowRegistrationForm(true)}
                    className="w-full py-4 bg-primary-600 text-white font-bold rounded-xl shadow-md hover:bg-primary-700 transition"
                  >
                    Continue to Registration
                  </button>
                  <div className="text-center">
                    <Link to="/login" className="text-primary-600 font-semibold">
                      Already have an account? Login here
                    </Link>
                  </div>
                </div>
              )}

              {/* Error */}
              {showRegistrationForm && error && (
                <div className="mb-6 p-4 bg-red-50 border-l-4 border-red-500 rounded-lg flex items-start space-x-3">
                  <svg className="w-5 h-5 text-red-500" fill="currentColor" viewBox="0 0 20 20">
                    <path fillRule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zM8.707 7.293a1 1 0 00-1.414 1.414L8.586 10l-1.293 1.293a1 1 0 101.414 1.414L10 11.414l1.293 1.293a1 1 0 001.414-1.414L11.414 10l1.293-1.293a1 1 0 00-1.414-1.414L10 8.586 8.707 7.293z" clipRule="evenodd" />
                  </svg>
                  <p className="text-sm text-red-700 font-medium">{error}</p>
                </div>
              )}

              {showRegistrationForm && (
              <form onSubmit={handleSubmit} className="space-y-8">

                {/* Role Selection removed: only students can self-register */}

                {/* STUDENT FORM */}
                {formData.role === 'student' && (
                  <>
                    {/* Student Details */}
                    <div className="bg-white rounded-2xl p-4 sm:p-6 shadow-md border-2 border-primary-100">
                      <h3 className="text-xl font-bold text-primary-700 mb-4">Student Details</h3>

                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">

                        {/* First Name */}
                        <div>
                          <label className="block font-semibold mb-1">First Name *</label>
                          <input
                            type="text"
                            name="firstName"
                            value={formData.firstName}
                            onChange={handleChange}
                            onBlur={handleNameBlur}
                            aria-invalid={Boolean(fieldErrors.firstName)}
                            className={inputClass(Boolean(fieldErrors.firstName))}
                            placeholder="Enter your first name"
                          />
                          <FieldMessage error={fieldErrors.firstName} note="Capitalization is corrected automatically." />
                        </div>

                        {/* Last Name */}
                        <div>
                          <label className="block font-semibold mb-1">Last Name *</label>
                          <input
                            type="text"
                            name="lastName"
                            value={formData.lastName}
                            onChange={handleChange}
                            onBlur={handleNameBlur}
                            aria-invalid={Boolean(fieldErrors.lastName)}
                            className={inputClass(Boolean(fieldErrors.lastName))}
                            placeholder="Enter your last name"
                          />
                          <FieldMessage error={fieldErrors.lastName} note="Capitalization is corrected automatically." />
                        </div>

                        {/* Student Email */}
                        <div>
                          <label className="block font-semibold mb-1">Student Email *</label>
                          <input
                            type="email"
                            name="studentEmail"
                            value={formData.studentEmail}
                            onChange={handleChange}
                            onBlur={handleNameBlur}
                            aria-invalid={Boolean(fieldErrors.studentEmail)}
                            className={inputClass(Boolean(fieldErrors.studentEmail))}
                            placeholder="example@gmail.com"
                          />
                          <FieldMessage error={fieldErrors.studentEmail} note="Must end in @gmail.com." />
                        </div>

                        {/* Grade Level */}
                        <div>
                          <label className="block font-semibold mb-1">Grade & Section *</label>
                          <select
                            name="gradeLevel"
                            value={formData.gradeLevel}
                            onChange={handleChange}
                            onBlur={handleNameBlur}
                            aria-invalid={Boolean(fieldErrors.gradeLevel)}
                            className={inputClass(Boolean(fieldErrors.gradeLevel))}
                          >
                            <option value="">Select grade</option>
                            {[7, 8, 9, 10].map((grade) => (
                              <option key={grade} value={String(grade)}>Grade {grade}</option>
                            ))}
                          </select>
                          <FieldMessage error={fieldErrors.gradeLevel} note="Choose your current grade level." />
                        </div>

                        <div>
                          <label className="block font-semibold mb-1">Section *</label>
                          <input
                            type="text"
                            name="section"
                            value={formData.section}
                            onChange={handleChange}
                            onBlur={handleNameBlur}
                            aria-invalid={Boolean(fieldErrors.section)}
                            className={inputClass(Boolean(fieldErrors.section))}
                            placeholder="e.g., Rizal"
                            maxLength={50}
                          />
                          <FieldMessage error={fieldErrors.section} note="Enter the official section name." />
                        </div>

                        {/* LRN */}
                        <div className="md:col-span-2">
                          <label className="block font-semibold mb-1">LRN *</label>
                          <input
                            type="text"
                            name="lrn"
                            value={formData.lrn}
                            onChange={handleChange}
                            onBlur={handleNameBlur}
                            aria-invalid={Boolean(fieldErrors.lrn)}
                            className={inputClass(Boolean(fieldErrors.lrn))}
                            placeholder="109323XXXXXX"
                            inputMode="numeric"
                            maxLength={12}
                            pattern="109323[0-9]{6}"
                          />
                          <FieldMessage error={fieldErrors.lrn} note="12-digit number starting with 109323." />
                        </div>
                      </div>
                    </div>

                    {/* Parent Info */}
                    <div className="bg-white rounded-2xl p-4 sm:p-6 shadow-md border-2 border-primary-100">
                      <h3 className="text-xl font-bold text-primary-700 mb-4">Parent / Guardian Information</h3>

                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">

                        <div className="md:col-span-2">
                          <label className="block font-semibold mb-1">Parent Name *</label>
                          <input
                            type="text"
                            name="parentName"
                            value={formData.parentName}
                            onChange={handleChange}
                            onBlur={handleNameBlur}
                            aria-invalid={Boolean(fieldErrors.parentName)}
                            className={inputClass(Boolean(fieldErrors.parentName))}
                            placeholder="Enter parent/guardian full name"
                          />
                          <FieldMessage error={fieldErrors.parentName} note="Capitalization is corrected automatically." />
                        </div>

                        <div>
                          <label className="block font-semibold mb-1">Parent Email *</label>
                          <input
                            type="email"
                            name="parentEmail"
                            value={formData.parentEmail}
                            onChange={handleChange}
                            onBlur={handleNameBlur}
                            aria-invalid={Boolean(fieldErrors.parentEmail)}
                            className={inputClass(Boolean(fieldErrors.parentEmail))}
                            placeholder="example@gmail.com"
                          />
                          <FieldMessage error={fieldErrors.parentEmail} note="Must end in @gmail.com." />
                        </div>

                        <div>
                          <label className="block font-semibold mb-1">Parent Contact *</label>
                          <input
                            type="text"
                            name="parentContact"
                            value={formData.parentContact}
                            onChange={handleChange}
                            onBlur={handleNameBlur}
                            aria-invalid={Boolean(fieldErrors.parentContact)}
                            className={inputClass(Boolean(fieldErrors.parentContact))}
                            placeholder="09XXXXXXXXX"
                            inputMode="numeric"
                            maxLength={11}
                            pattern="09[0-9]{9}"
                          />
                          <FieldMessage error={fieldErrors.parentContact} note="11 digits starting with 09." />
                        </div>
                      </div>
                    </div>

                    <div className="bg-white rounded-2xl p-4 sm:p-6 shadow-md border-2 border-primary-100">
                      <h3 className="text-xl font-bold text-primary-700 mb-4">Proof of Enrollment</h3>
                      <div>
                        <label className="block font-semibold mb-1">School ID *</label>
                        <input
                          type="file"
                          accept=".jpg,.jpeg,.png,.pdf,image/jpeg,image/png,application/pdf"
                          onChange={handleFileChange}
                          aria-invalid={Boolean(fieldErrors.schoolIdProof)}
                          className={inputClass(Boolean(fieldErrors.schoolIdProof))}
                        />
                        {formData.schoolIdProof && (
                          <p className="mt-2 text-sm text-gray-600">Selected file: {formData.schoolIdProof.name}</p>
                        )}
                        <FieldMessage error={fieldErrors.schoolIdProof} note="JPG, JPEG, PNG, or PDF only. Maximum file size: 10 MB." />
                      </div>
                    </div>
                  </>
                )}

                {/* Guidance Counselor form removed: counselors will receive provisioned accounts */}

                {/* Username + Password */}
                <div className="bg-white rounded-2xl p-4 sm:p-6 shadow-md border-2 border-primary-100">
                  <h3 className="text-xl font-bold text-primary-700 mb-4">Login Credentials</h3>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">

                    <div className="md:col-span-2">
                      <label className="block font-semibold mb-1">Username *</label>
                      <input
                        type="text"
                        name="username"
                        value={formData.username}
                        onChange={handleChange}
                        onBlur={handleNameBlur}
                        aria-invalid={Boolean(fieldErrors.username)}
                        className={inputClass(Boolean(fieldErrors.username))}
                        placeholder="Choose a username"
                      />
                      <FieldMessage error={fieldErrors.username} note="You will use this username to log in." />
                    </div>

                    <div>
                      <label className="block font-semibold mb-1">Password *</label>
                      <div className="relative">
                        <input
                          type={showPassword ? 'text' : 'password'}
                          name="password"
                          value={formData.password}
                          onChange={handleChange}
                          onBlur={handleNameBlur}
                          aria-invalid={Boolean(fieldErrors.password)}
                          className={inputClass(Boolean(fieldErrors.password), 'pr-12')}
                          placeholder="Minimum 8 characters"
                          minLength={8}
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
                      <div className={`mt-2 rounded-lg border px-3 py-2 text-xs ${formData.password.length >= 8
                        ? 'border-green-200 bg-green-50 text-green-700'
                        : 'border-yellow-200 bg-yellow-50 text-yellow-800'}`}>
                        <p className="font-semibold">To continue, your password must:</p>
                        <p className="mt-1">
                          <span aria-hidden="true">{formData.password.length >= 8 ? '✓' : '○'}</span>{' '}
                          Contain at least 8 characters
                          {formData.password.length > 0 && formData.password.length < 8
                            ? ` (${8 - formData.password.length} more needed)`
                            : ''}
                        </p>
                      </div>
                      {fieldErrors.password && <FieldMessage error={fieldErrors.password} />}
                    </div>

                    <div>
                      <label className="block font-semibold mb-1">Confirm Password *</label>
                      <div className="relative">
                        <input
                          type={showConfirmPassword ? 'text' : 'password'}
                          name="confirmPassword"
                          value={formData.confirmPassword}
                          onChange={handleChange}
                          onBlur={handleNameBlur}
                          aria-invalid={Boolean(fieldErrors.confirmPassword)}
                          className={inputClass(Boolean(fieldErrors.confirmPassword), 'pr-12')}
                          placeholder="Re-enter your password"
                          minLength={8}
                        />
                        <button
                          type="button"
                          onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                          className="absolute inset-y-0 right-3 flex items-center text-gray-400 hover:text-primary-600 transition-colors"
                          aria-label={showConfirmPassword ? "Hide password" : "Show password"}
                        >
                          {showConfirmPassword ? (
                            <EyeOff size={20} strokeWidth={2} />
                          ) : (
                            <Eye size={20} strokeWidth={2} />
                          )}
                        </button>
                      </div>
                      <FieldMessage
                        error={fieldErrors.confirmPassword}
                        note={formData.confirmPassword && formData.confirmPassword === formData.password
                          ? '✓ Passwords match.'
                          : 'Enter the same password again.'}
                        success={Boolean(formData.confirmPassword && formData.confirmPassword === formData.password)}
                      />
                    </div>
                  </div>
                </div>

                {/* Submit */}
                <button
                  type="submit"
                  disabled={loading}
                  className="w-full py-4 bg-primary-600 text-white font-bold rounded-xl shadow-md hover:bg-primary-700 disabled:opacity-50"
                >
                  {loading ? 'Creating Account...' : 'Create Account'}
                </button>
              </form>
              )}

              {/* Login Redirect */}
              {showRegistrationForm && (
              <div className="text-center mt-6">
                <Link to="/login" className="text-primary-600 font-semibold">
                  Already have an account? Login here
                </Link>
              </div>
              )}

            </div>
          </div>
        </div>
      </main>

      <Footer />
    </PageBackground>
  );
};

export default Register;
