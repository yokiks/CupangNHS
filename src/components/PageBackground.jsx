import { useShowBell } from '../context/BellContext'

const PageBackground = ({ children }) => {
  // The bell lives in the root layout (App.jsx) so it survives page changes;
  // this page asks for it.
  useShowBell()
  return (
    <div className="min-h-screen min-h-dvh flex flex-col relative overflow-hidden">
      {/* Background Image with Overlay - Optimized for performance and mobile */}
      <div 
        className="fixed inset-0 -z-10 bg-cover bg-center bg-no-repeat will-change-transform"
        style={{
          backgroundImage: 'url(/images/cunhs_bg.jpg)',
          backgroundSize: 'cover',
          backgroundPosition: 'center',
          transform: 'translateZ(0)', // Force GPU acceleration
          backfaceVisibility: 'hidden', // Optimize rendering
          WebkitTransform: 'translateZ(0)', // Safari support
        }}
      >
        <div 
          className="absolute inset-0 bg-gradient-to-b from-white/95 via-white/90 to-primary-50/90 md:from-white/90 md:via-white/85 md:to-primary-50/85"
          style={{
            backdropFilter: 'blur(1px)', // Reduced blur for mobile performance
            WebkitBackdropFilter: 'blur(1px)',
          }}
        />
      </div>
      
      {/* No z-index here: page modals and the bell share one stacking context. */}
      <div className="relative flex flex-col min-h-screen min-h-dvh">
        {children}
      </div>
    </div>
  )
}

export default PageBackground

