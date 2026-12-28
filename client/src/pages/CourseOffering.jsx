import { useState } from 'react';
import Review from './Review.jsx';
import Offerings from './Offerings.jsx';
import Approvals from './Approvals.jsx';
import ReviewPanel from '../components/ReviewPanel.jsx';

/** One module for the whole offering: Automatic Offering, Offered Courses and Offering Approval. */
export default function CourseOffering({ me, period, refresh }) {
  const tabs = [
    ['auto', 'Automatic Offering', ['committee']],
    ['offered', 'Offered Courses', ['committee', 'department_head', 'school_dean', 'deputy_director', 'director']],
    ['approval', 'Offering Approval', ['committee', 'department_head', 'school_dean']],
  ].filter(([, , roles]) => roles.includes(me.role));
  const [tab, setTab] = useState(tabs[0][0]);
  return (
    <>
      <div className="tabs" role="tablist" aria-label="Course offering">{tabs.map(([k, label]) => (
        <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'on' : 'ghost'} onClick={() => setTab(k)}>{label}</button>))}</div>
      {tab === 'auto' && <Review me={me} period={period} refresh={refresh} />}
      {tab === 'offered' && <Offerings me={me} period={period} refresh={refresh} />}
      {tab === 'approval' && (me.role === 'school_dean' ? <Approvals me={me} period={period} /> : (
        <>
          <p className="lead">{me.role === 'committee' ? 'Send the offering to the department heads, then publish it after the school dean approves.' : `Review the ${me.dept_code} courses on the Offered Courses tab, then approve or return them here.`}</p>
          <ReviewPanel me={me} period={period} />
        </>))}
    </>
  );
}
