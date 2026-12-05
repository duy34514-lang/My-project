import { useState } from "react";
import { useOutletContext } from "react-router-dom";
import JobComposer from "../components/JobComposer.jsx";
import JobCard from "../components/JobCard.jsx";
import QuickChat from "../components/QuickChat.jsx";

const INITIAL_JOBS = [
  {
    id: 1,
    authorName: "Nguyễn Văn A",
    authorRole: "Người thuê",
    authorTitle: "Chủ nhà hàng",
    avatarClass: "shirt-white",
    title: "Tuyển nhân viên phục vụ casual cho nhà hàng chay",
    location: "Quận 1, TP.HCM",
    time: "Hôm nay, 18:00 - 22:00",
    salary: "Lương: 35.000đ/giờ - Trả sau ca",
    note: "chỉ tuyển nam và có sức khỏe",
    liked: false,
    applied: false,
    saved: false,
  },
  {
    id: 2,
    authorName: "Nguyễn Văn A",
    authorRole: "Người thuê",
    authorTitle: "Chủ nhà hàng",
    avatarClass: "shirt-white",
    title: "Tuyển nhân viên phục vụ casual cho nhà hàng chay",
    location: "Quận 1, TP.HCM",
    time: "Hôm nay, 18:00 - 22:00",
    salary: "Lương: 35.000đ/giờ - Trả sau ca",
    note: "--",
    liked: false,
    applied: false,
    saved: false,
  },
];

const INITIAL_CONTACTS = [
  {
    id: 1,
    name: "Nguyễn Văn B",
    preview: "em tới chưa anh ơi?",
    avatarClass: "shirt-dark",
    online: true,
  },
  {
    id: 2,
    name: "Nguyễn Văn B",
    preview: "em tới chưa anh ơi?",
    avatarClass: "shirt-orange",
    online: true,
  },
  {
    id: 3,
    name: "Nguyễn Văn B",
    preview: "em tới chưa anh ơi?",
    avatarClass: "shirt-blue",
    online: true,
  },
  {
    id: 4,
    name: "Nguyễn Văn B",
    preview: "em tới chưa anh ơi?",
    avatarClass: "shirt-white",
    online: true,
  },
];

export default function HomePage() {
  const { keyword = "" } = useOutletContext() || {};
  const [jobs, setJobs] = useState(INITIAL_JOBS);
  const [activeContactId, setActiveContactId] = useState(1);

  const handleToggleJobField = (id, field) => {
    setJobs((prev) =>
      prev.map((job) =>
        job.id === id ? { ...job, [field]: !job[field] } : job,
      ),
    );
  };

  const query = keyword.trim().toLowerCase();
  const filteredJobs = query
    ? jobs.filter((job) =>
        [job.title, job.authorName, job.location, job.salary, job.note]
          .join(" ")
          .toLowerCase()
          .includes(query),
      )
    : jobs;

  return (
    <>
      <JobComposer />

      <div className="workspace-grid">
        <section className="job-feed">
          {filteredJobs.map((job) => (
            <JobCard
              key={job.id}
              job={job}
              onToggle={handleToggleJobField}
            />
          ))}
        </section>

        <QuickChat
          contacts={INITIAL_CONTACTS}
          activeId={activeContactId}
          onSelect={setActiveContactId}
        />
      </div>
    </>
  );
}
