import { audit, httpError, objectId, pick } from '../utils/helpers.js';

// List/create/update for the simple academic collections (departments, courses, classes). No delete: deactivate instead.
export function crud(Model, { fields, populate }) {
  const name = Model.modelName.toLowerCase();
  const withPopulate = (q) => (populate ? q.populate(populate) : q);

  return {
    async list(req, res) {
      res.json({ success: true, data: await withPopulate(Model.find().sort({ isActive: -1, createdAt: -1 })) });
    },

    async create(req, res) {
      const doc = await Model.create(pick(req.body, fields));
      await audit(req, `${name}.create`, Model.modelName, doc._id, pick(doc.toObject(), fields));
      res.status(201).json({ success: true, data: await withPopulate(Model.findById(doc._id)) });
    },

    async update(req, res) {
      const doc = await Model.findById(objectId(req.params.id));
      if (!doc) throw httpError(404, `${Model.modelName} not found`);
      const changes = pick(req.body, [...fields, 'isActive']);
      doc.set(changes);
      await doc.save();
      await audit(req, `${name}.update`, Model.modelName, doc._id, changes);
      res.json({ success: true, data: await withPopulate(Model.findById(doc._id)) });
    },
  };
}
