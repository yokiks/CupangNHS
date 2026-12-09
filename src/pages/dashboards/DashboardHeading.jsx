// The title block at the top of every role's dashboard.
const DashboardHeading = ({ title, subtitle }) => (
  <div className="mb-6 md:mb-8">
    <h1 className="text-2xl sm:text-3xl md:text-4xl font-bold text-primary-600 mb-2">{title}</h1>
    <p className="text-gray-600">{subtitle}</p>
  </div>
)

export default DashboardHeading
