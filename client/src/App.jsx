import { useCallback, useEffect, useRef, useState } from 'react';
import { apiRequest, getStoredToken, setStoredToken } from './api/client.js';
import PublicHeader from './components/PublicHeader.jsx';
import HomeScreen from './components/HomeScreen.jsx';
import AuthScreen from './components/AuthScreen.jsx';
import CourseScreen from './components/CourseScreen.jsx';
import CheckoutScreen from './components/CheckoutScreen.jsx';
import PlayerScreen from './components/PlayerScreen.jsx';
import LabSetupScreen from './components/LabSetupScreen.jsx';
import WorkspaceScreen from './components/WorkspaceScreen.jsx';
import ResultsScreen from './components/ResultsScreen.jsx';
import SharedReportView from './components/SharedReportView.jsx';
import MentorQueueModal from './components/MentorQueueModal.jsx';
import Toast from './components/Toast.jsx';

export default function App() {
  const [screen, setScreen] = useState('home');
  const [authMode, setAuthMode] = useState('login');
  const [user, setUser] = useState(null);
  const [courses, setCourses] = useState([]);
  const [selectedCourseSlug, setSelectedCourseSlug] = useState('complete-mern-stack-development');
  const [enrollmentsByCourseId, setEnrollmentsByCourseId] = useState({});
  const [pendingAction, setPendingAction] = useState(null); // { type: 'enroll_demo' | 'checkout', courseId }
  const [activeSessionBundle, setActiveSessionBundle] = useState(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [showMentorQueue, setShowMentorQueue] = useState(false);
  const [shareToken, setShareToken] = useState(() => new URLSearchParams(window.location.search).get('share') || '');
  const [toastMsg, setToastMsg] = useState('');
  const toastTimerRef = useRef(null);

  const showToast = useCallback((msg) => {
    setToastMsg(msg);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToastMsg(''), 4200);
  }, []);

  const loadCatalogAndSession = useCallback(async () => {
    const data = await apiRequest('/api/courses');
    setCourses(data.courses || []);
    const map = {};
    for (const c of data.courses || []) {
      if (c.enrollment) map[c.id] = c.enrollment;
    }
    setEnrollmentsByCourseId(map);
  }, []);

  useEffect(() => {
    const token = getStoredToken();
    if (token) {
      apiRequest('/api/auth/me')
        .then((res) => setUser(res.user))
        .catch(() => setStoredToken(''));
    }
    loadCatalogAndSession().catch((err) => showToast(err.message));
  }, [loadCatalogAndSession, showToast]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const paymentStatus = params.get('payment');
    const courseId = params.get('courseId');
    if (paymentStatus === 'success') {
      showToast('Payment successful! Your course is unlocked.');
      loadCatalogAndSession();
      setScreen('player');
      window.history.replaceState({}, '', '/');
    } else if (paymentStatus === 'failed') {
      showToast('Payment was failed or cancelled. Please try again.');
      setScreen('checkout');
      window.history.replaceState({}, '', '/');
    }
  }, [showToast, loadCatalogAndSession]);

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [screen, shareToken]);

  const selectedCourse =
    courses.find((c) => c.slug === selectedCourseSlug) ||
    courses[0] || {
      id: 1,
      slug: 'complete-mern-stack-development',
      title: 'Complete MERN Stack Development',
      subtitle: 'Build modern web applications from scratch',
      instructor_name: 'John Developer',
      rating: 4.7,
      review_count: 2430,
      price_bdt: 1499,
      original_price_bdt: 3999,
      badge: 'Bestseller',
      thumb_class: 'thumb-one',
      thumb_label: 'MERN STACK'
    };

  const currentEnrollment = enrollmentsByCourseId[selectedCourse.id] || null;

  function navigate(nextScreen, opts = {}) {
    if (opts.mode) setAuthMode(opts.mode);
    setScreen(nextScreen);
  }

  async function enrollDemoForCourse(course) {
    if (!user && !getStoredToken()) {
      setPendingAction({ type: 'enroll_demo', course });
      showToast('Please log in or sign up to enroll in the course demo.');
      navigate('auth', { mode: 'login' });
      return;
    }
    try {
      const res = await apiRequest(`/api/courses/${course.id}/enroll-demo`, { method: 'POST' });
      setEnrollmentsByCourseId((prev) => ({ ...prev, [course.id]: res.enrollment }));
      showToast('Course added to your learning list.');
      setScreen('player');
    } catch (err) {
      showToast(err.message);
    }
  }

  async function handleAuthSuccess(authData) {
    setStoredToken(authData.token);
    setUser(authData.user);
    await loadCatalogAndSession();

    if (pendingAction?.type === 'enroll_demo') {
      const targetCourse = pendingAction.course || selectedCourse;
      setPendingAction(null);
      const res = await apiRequest(`/api/courses/${targetCourse.id}/enroll-demo`, { method: 'POST' });
      setEnrollmentsByCourseId((prev) => ({ ...prev, [targetCourse.id]: res.enrollment }));
      setScreen('player');
      return;
    }

    if (pendingAction?.type === 'checkout') {
      setPendingAction(null);
      setScreen('checkout');
      return;
    }

    if (pendingAction?.type === 'mentor_review' && activeSessionBundle) {
      setPendingAction(null);
      const refreshed = await apiRequest(`/api/lab/sessions/${activeSessionBundle.session.id}`);
      setActiveSessionBundle(refreshed);
      setScreen('results');
      return;
    }

    setScreen('home');
  }

  function handleLogout() {
    setStoredToken('');
    setUser(null);
    setEnrollmentsByCourseId({});
    setPendingAction(null);
    setScreen('home');
    showToast('Logged out.');
  }

  if (shareToken) {
    return (
      <>
        <SharedReportView
          shareToken={shareToken}
          onExitShare={() => {
            window.history.replaceState({}, '', '/');
            setShareToken('');
          }}
        />
        <Toast message={toastMsg} />
      </>
    );
  }

  const hidePublicHeader = ['player', 'lab', 'workspace', 'results'].includes(screen);

  return (
    <>
      {!hidePublicHeader && (
        <PublicHeader
          user={user}
          searchQuery={searchQuery}
          onSearchChange={setSearchQuery}
          onNavigate={navigate}
          onLogout={handleLogout}
          onOpenMentorQueue={() => setShowMentorQueue(true)}
        />
      )}

      {screen === 'home' && (
        <HomeScreen
          courses={courses}
          searchQuery={searchQuery}
          onSelectCourse={(course) => {
            setSelectedCourseSlug(course.slug);
            setScreen('course');
          }}
          onNavigate={navigate}
        />
      )}

      {screen === 'auth' && (
        <AuthScreen
          key={authMode}
          initialMode={authMode}
          onAuthSuccess={handleAuthSuccess}
          onNavigate={navigate}
          showToast={showToast}
        />
      )}

      {screen === 'course' && (
        <CourseScreen
          course={selectedCourse}
          enrollment={currentEnrollment}
          onBuyNow={() => setScreen('checkout')}
          onEnrollDemo={() => enrollDemoForCourse(selectedCourse)}
          onGoPlayer={() => setScreen('player')}
        />
      )}

      {screen === 'checkout' && (
        <CheckoutScreen
          user={user}
          course={selectedCourse}
          onRequireAuth={(actionType) => {
            setPendingAction({ type: actionType, course: selectedCourse });
            navigate('auth', { mode: 'login' });
          }}
          onPurchaseVerified={(enrollment) => {
            setEnrollmentsByCourseId((prev) => ({ ...prev, [selectedCourse.id]: enrollment }));
            setScreen('player');
          }}
          showToast={showToast}
        />
      )}

      {screen === 'player' && (
        <PlayerScreen
          course={selectedCourse}
          enrollment={currentEnrollment}
          onEnrollmentUpdate={(enr) => setEnrollmentsByCourseId((prev) => ({ ...prev, [selectedCourse.id]: enr }))}
          onBackToCourse={() => setScreen('course')}
          onLaunchLab={() => {
            if (!currentEnrollment) {
              showToast('Please enroll in the course before opening the Practical Incident Lab.');
              setScreen('course');
              return;
            }
            setScreen('lab');
          }}
          showToast={showToast}
        />
      )}

      {screen === 'lab' && (
        <LabSetupScreen
          course={selectedCourse}
          activeSessionBundle={activeSessionBundle}
          onSessionPrepared={(bundle) => setActiveSessionBundle(bundle)}
          onLaunchWorkspace={() => setScreen('workspace')}
          onViewResults={(bundle) => {
            setActiveSessionBundle(bundle);
            setScreen('results');
          }}
          onExitLab={() => setScreen('player')}
          showToast={showToast}
        />
      )}

      {screen === 'workspace' && (
        <WorkspaceScreen
          sessionBundle={activeSessionBundle}
          onBundleUpdate={(bundle) => setActiveSessionBundle(bundle)}
          onVerificationSuccess={(bundle) => {
            setActiveSessionBundle(bundle);
            setScreen('results');
          }}
          showToast={showToast}
        />
      )}

      {screen === 'results' && (
        <ResultsScreen
          user={user}
          sessionBundle={activeSessionBundle}
          onBundleUpdate={(bundle) => setActiveSessionBundle(bundle)}
          onBackToCourse={() => setScreen('player')}
          onBackHome={() => setScreen('home')}
          onOpenAuthForMentor={() => {
            setPendingAction({ type: 'mentor_review' });
            navigate('auth', { mode: 'login' });
          }}
          onOpenSharedUrl={(token) => {
            window.history.replaceState({}, '', `/?share=${token}`);
            setShareToken(token);
          }}
          showToast={showToast}
        />
      )}

      {showMentorQueue && (
        <MentorQueueModal
          onClose={() => setShowMentorQueue(false)}
          onSelectSession={(bundle) => {
            setShowMentorQueue(false);
            setActiveSessionBundle(bundle);
            setScreen('results');
          }}
          showToast={showToast}
        />
      )}

      <Toast message={toastMsg} />
    </>
  );
}
