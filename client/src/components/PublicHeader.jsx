export default function PublicHeader({
  user,
  searchQuery,
  onSearchChange,
  onNavigate,
  onLogout,
  onOpenMentorQueue
}) {
  return (
    <div id="public-header" className="topbar">
      <div className="brand" role="button" tabIndex={0} onClick={() => onNavigate('home')}>
        udemy<span>.</span>
      </div>
      <button className="cat" onClick={() => onNavigate('home')}>Categories</button>
      <div className="search">
        <span>⌕</span>
        <input
          aria-label="Search"
          placeholder="Search for anything"
          value={searchQuery}
          onChange={(e) => onSearchChange(e.target.value)}
        />
      </div>
      <a className="headlink desktop" href="#home" onClick={(e) => { e.preventDefault(); onNavigate('home'); }}>
        Udemy Business
      </a>
      <a className="headlink desktop" href="#home" onClick={(e) => { e.preventDefault(); onNavigate('home'); }}>
        Teach on Udemy
      </a>
      <div className="head-actions">
        {user ? (
          <>
            <span className="role-chip">{user.role}</span>
            <span className="headlink desktop" style={{ fontWeight: 700 }}>{user.fullName}</span>
            {(user.role === 'MENTOR' || user.role === 'ADMIN') && (
              <button className="btn small" onClick={onOpenMentorQueue}>
                Mentor Queue
              </button>
            )}
            <button className="btn small" onClick={onLogout}>Log out</button>
          </>
        ) : (
          <>
            <a className="headlink" href="#auth" onClick={(e) => { e.preventDefault(); onNavigate('auth', { mode: 'login' }); }}>
              Log in
            </a>
            <button className="btn primary small" onClick={() => onNavigate('auth', { mode: 'signup' })}>
              Sign up
            </button>
          </>
        )}
        <button className="btn ghost small" aria-label="Cart" onClick={() => onNavigate('checkout')}>
          🛒
        </button>
      </div>
    </div>
  );
}
