/**
 * Health Controller
 * Provides operational status for the IN-COAST GIS Backend
 */

const getHealth = (req, res) => {
  return res.status(200).json({
    status: 'ok',
    service: 'IN-COAST GIS Backend'
  });
};

module.exports = {
  getHealth
};
